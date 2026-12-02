"""Flask backend for Inventarisasi Inovasi BPS se-Banten (MariaDB inovasi36)."""

from __future__ import annotations

import csv
import io
import os
from functools import wraps
from typing import Any, Callable

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
import pymysql
from dotenv import load_dotenv
from flask import Flask, Response, jsonify, render_template, request, send_from_directory, session

import db

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(BASE_DIR, ".env"))

app = Flask(__name__)
app.secret_key = os.getenv("FLASK_SECRET_KEY", "dev-inovasi36-change-me")
app.config["SESSION_COOKIE_HTTPONLY"] = True
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"
app.config["TEMPLATES_AUTO_RELOAD"] = True
app.json.ensure_ascii = False

VALID_ROLES = {"Admin Provinsi", "Admin Kabupaten/Kota"}
WRITE_ROLES = {"Admin Provinsi", "Admin Kabupaten/Kota"}
VALID_KATEGORI = {"Aplikasi/Sistem Informasi", "Non-Aplikasi/Sistem Informasi"}
VALID_SATKER = {
    "BPS Provinsi Banten",
    "BPS Kab. Pandeglang",
    "BPS Kab. Lebak",
    "BPS Kab. Tangerang",
    "BPS Kab. Serang",
    "BPS Kota Tangerang",
    "BPS Kota Cilegon",
    "BPS Kota Serang",
    "BPS Kota Tangerang Selatan",
}
VALID_BULAN = {
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember",
}

INNOVATION_COLUMNS = [
    "id",
    "nama_satker",
    "kategori_inovasi",
    "nama_inovasi",
    "deskripsi_inovasi",
    "manfaat_tujuan_inovasi",
    "pembuat_inovasi",
    "target_pengguna_inovasi",
    "waktu_mulai_pemberlakuan",
    "link_url_inovasi",
    "link_buku_pedoman",
]

EXCEL_HEADERS = [
    "ID",
    "Nama Satker",
    "Kategori Inovasi",
    "Nama Inovasi",
    "Deskripsi Inovasi",
    "Manfaat / Tujuan Inovasi",
    "Pembuat Inovasi",
    "Target Pengguna Inovasi",
    "Waktu Mulai Pemberlakuan",
    "Link URL Inovasi",
    "Link Buku Pedoman",
]

REQUIRED_INNOVATION_FIELDS = [
    ("nama_satker", "Nama Satker", 100),
    ("kategori_inovasi", "Kategori Inovasi", 100),
    ("nama_inovasi", "Nama Inovasi", 255),
    ("deskripsi_inovasi", "Deskripsi Inovasi", None),
    ("manfaat_tujuan_inovasi", "Manfaat/Tujuan Inovasi", None),
    ("pembuat_inovasi", "Pembuat Inovasi", 255),
    ("target_pengguna_inovasi", "Target Pengguna Inovasi", 255),
    ("waktu_mulai_pemberlakuan", "Waktu Mulai Pemberlakuan", 50),
]


def write_required(fn: Callable[..., Any]) -> Callable[..., Any]:
    """Require Admin Provinsi or Admin Kabupaten/Kota role."""
    @wraps(fn)
    def wrapper(*args: Any, **kwargs: Any) -> Any:
        if not session.get("user"):
            return jsonify({"error": "Autentikasi diperlukan."}), 401
        if session.get("role") not in WRITE_ROLES:
            return jsonify({"error": "Hak akses ditolak."}), 403
        return fn(*args, **kwargs)
    return wrapper


def admin_required(fn: Callable[..., Any]) -> Callable[..., Any]:
    """Require Admin Provinsi role."""
    @wraps(fn)
    def wrapper(*args: Any, **kwargs: Any) -> Any:
        if not session.get("user"):
            return jsonify({"error": "Autentikasi diperlukan."}), 401
        if session.get("role") != "Admin Provinsi":
            return jsonify({"error": "Hak akses ditolak. Khusus Admin Provinsi."}), 403
        return fn(*args, **kwargs)
    return wrapper


def operator_satker_scope() -> str | None:
    """Return assigned satker if logged in as Admin Kabupaten/Kota, else None."""
    if session.get("role") == "Admin Kabupaten/Kota":
        satker = session.get("satker")
        return str(satker).strip() if satker else None
    return None


def validate_innovation_payload(data: dict[str, Any] | None) -> tuple[dict[str, Any] | None, str | None]:
    """Validate and normalize innovation JSON payload for insert/update."""
    if not isinstance(data, dict):
        return None, "Payload JSON tidak valid."

    cleaned: dict[str, Any] = {}
    for field, label, max_len in REQUIRED_INNOVATION_FIELDS:
        val = data.get(field)
        text = str(val).strip() if val is not None else ""
        if not text:
            return None, f"{label} wajib diisi."
        if max_len and len(text) > max_len:
            return None, f"{label} maksimal {max_len} karakter."
        cleaned[field] = text

    if cleaned["kategori_inovasi"] not in VALID_KATEGORI:
        return None, "Kategori Inovasi tidak valid."
    if cleaned["waktu_mulai_pemberlakuan"] not in VALID_BULAN:
        return None, "Bulan pemberlakuan tidak valid."

    for opt_field, opt_label in [("link_url_inovasi", "Link URL Inovasi"), ("link_buku_pedoman", "Link Buku Pedoman")]:
        raw_opt = data.get(opt_field)
        opt_text = str(raw_opt).strip() if raw_opt is not None else ""
        if len(opt_text) > 500:
            return None, f"{opt_label} maksimal 500 karakter."
        cleaned[opt_field] = opt_text if opt_text else None

    return cleaned, None


def has_valid_url(val: Any) -> bool:
    """Match frontend semantics for non-empty link fields (excluding '-')."""
    if val is None:
        return False
    text = str(val).strip()
    return text != "" and text != "-"


def query_filtered_innovations() -> list[dict[str, Any]]:
    """Query MariaDB innovations applying optional request query filters."""
    satker = (request.args.get("satker") or "").strip()
    kategori = (request.args.get("kategori") or "").strip()
    bulan = (request.args.get("bulan") or "").strip()
    kelengkapan = (request.args.get("kelengkapan") or "").strip()
    q = (request.args.get("q") or "").strip().lower()

    clauses: list[str] = []
    params: list[Any] = []
    if satker:
        clauses.append("nama_satker = %s")
        params.append(satker)
    if kategori:
        clauses.append("kategori_inovasi = %s")
        params.append(kategori)
    if bulan:
        clauses.append("waktu_mulai_pemberlakuan = %s")
        params.append(bulan)

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with db.db_cursor() as cur:
        cur.execute(
            f"SELECT {', '.join(INNOVATION_COLUMNS)} FROM inventarisasi_inovasi {where_sql} ORDER BY id ASC",
            params,
        )
        rows = cur.fetchall()

    filtered: list[dict[str, Any]] = []
    for row in rows:
        if kelengkapan == "has_url" and not has_valid_url(row.get("link_url_inovasi")):
            continue
        if kelengkapan == "has_doc" and not has_valid_url(row.get("link_buku_pedoman")):
            continue
        if kelengkapan == "no_doc" and has_valid_url(row.get("link_buku_pedoman")):
            continue
        if q:
            haystack = " ".join(
                str(row.get(k) or "")
                for k in (
                    "nama_satker",
                    "kategori_inovasi",
                    "nama_inovasi",
                    "deskripsi_inovasi",
                    "manfaat_tujuan_inovasi",
                    "pembuat_inovasi",
                    "target_pengguna_inovasi",
                    "waktu_mulai_pemberlakuan",
                )
            ).lower()
            if q not in haystack:
                continue
        filtered.append(row)
    return filtered


@app.get("/")
def index() -> str:
    """Serve the single-page dashboard shell."""
    return render_template("index.html")


@app.get("/favicon.ico")
def favicon() -> Response:
    """Serve SVG favicon to prevent browser 404s."""
    return send_from_directory(
        os.path.join(BASE_DIR, "static"),
        "favicon.svg",
        mimetype="image/svg+xml",
    )


@app.get("/api/auth/me")
def auth_me() -> Response:
    """Return current session state plus live aggregate statistics from MariaDB."""
    with db.db_cursor() as cur:
        cur.execute(
            """
            SELECT
              COUNT(*) AS total,
              COUNT(DISTINCT nama_satker) AS satker_active,
              COALESCE(SUM(kategori_inovasi = 'Aplikasi/Sistem Informasi'), 0) AS app_count
            FROM inventarisasi_inovasi
            """
        )
        stats_row = cur.fetchone() or {}

    user_info = None
    if session.get("user"):
        user_info = {
            "user": session["user"],
            "role": session.get("role", "Admin Kabupaten/Kota"),
            "satker": session.get("satker"),
        }

    return jsonify(
        {
            "authenticated": bool(user_info),
            "user": user_info,
            "stats": {
                "total": int(stats_row.get("total") or 0),
                "satker_active": int(stats_row.get("satker_active") or 0),
                "app_count": int(stats_row.get("app_count") or 0),
            },
        }
    )


@app.post("/api/auth/login")
def auth_login() -> tuple[Response, int] | Response:
    """Authenticate user against inovasi36.user and initialize session cookie."""
    data = request.get_json(silent=True) or {}
    username = str(data.get("user") or "").strip()
    password = str(data.get("password") or "")

    if not username or not password:
        return jsonify({"error": "Username dan password wajib diisi."}), 400

    with db.db_cursor() as cur:
        cur.execute("SELECT `user`, `password`, `role`, `satker` FROM `user` WHERE `user` = %s", (username,))
        row = cur.fetchone()

    if not row or not db.verify_password(row["password"], password):
        return jsonify({"error": "Username atau password tidak sesuai."}), 401

    session.clear()
    session["user"] = row["user"]
    session["role"] = row["role"]
    session["satker"] = row.get("satker")
    return jsonify({"user": row["user"], "role": row["role"], "satker": row.get("satker")})


@app.post("/api/auth/logout")
def auth_logout() -> Response:
    """Clear current user session."""
    session.clear()
    return jsonify({"ok": True})


@app.post("/api/auth/change-password")
def auth_change_password() -> tuple[Response, int] | Response:
    """Allow any authenticated user to change their own password."""
    username = session.get("user")
    if not username:
        return jsonify({"error": "Autentikasi diperlukan."}), 401

    data = request.get_json(silent=True) or {}
    current_password = str(data.get("current_password") or "")
    new_password = str(data.get("new_password") or "")
    confirm_password = str(data.get("confirm_password") or "")

    if not current_password or not new_password:
        return jsonify({"error": "Password saat ini dan password baru wajib diisi."}), 400
    if len(new_password) < 6:
        return jsonify({"error": "Password baru minimal 6 karakter."}), 400
    if new_password != confirm_password:
        return jsonify({"error": "Konfirmasi password baru tidak cocok."}), 400

    with db.db_cursor(commit=True) as cur:
        cur.execute("SELECT `password` FROM `user` WHERE `user` = %s", (username,))
        row = cur.fetchone()
        if not row or not db.verify_password(row["password"], current_password):
            return jsonify({"error": "Password saat ini tidak sesuai."}), 400

        cur.execute(
            "UPDATE `user` SET `password` = %s WHERE `user` = %s",
            (db.hash_password(new_password), username),
        )
    return jsonify({"ok": True})


@app.get("/api/innovations")
def list_innovations() -> Response:
    """Return all innovation records ordered by id ascending."""
    with db.db_cursor() as cur:
        cur.execute(
            f"SELECT {', '.join(INNOVATION_COLUMNS)} FROM inventarisasi_inovasi ORDER BY id ASC"
        )
        rows = cur.fetchall()
    return jsonify({"data": rows})


@app.post("/api/innovations")
@write_required
def create_innovation() -> tuple[Response, int]:
    """Insert a new innovation record into MariaDB (enforcing Admin Kabupaten/Kota scope)."""
    cleaned, err = validate_innovation_payload(request.get_json(silent=True))
    if err or cleaned is None:
        return jsonify({"error": err or "Input tidak valid."}), 400

    scope = operator_satker_scope()
    if scope and cleaned["nama_satker"] != scope:
        return jsonify({"error": f"Admin Kabupaten/Kota hanya dapat menambah inovasi untuk {scope}."}), 403

    with db.db_cursor(commit=True) as cur:
        cur.execute(
            """
            INSERT INTO inventarisasi_inovasi (
              nama_satker, kategori_inovasi, nama_inovasi, deskripsi_inovasi,
              manfaat_tujuan_inovasi, pembuat_inovasi, target_pengguna_inovasi,
              waktu_mulai_pemberlakuan, link_url_inovasi, link_buku_pedoman
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                cleaned["nama_satker"],
                cleaned["kategori_inovasi"],
                cleaned["nama_inovasi"],
                cleaned["deskripsi_inovasi"],
                cleaned["manfaat_tujuan_inovasi"],
                cleaned["pembuat_inovasi"],
                cleaned["target_pengguna_inovasi"],
                cleaned["waktu_mulai_pemberlakuan"],
                cleaned["link_url_inovasi"],
                cleaned["link_buku_pedoman"],
            ),
        )
        new_id = cur.lastrowid
        cur.execute(
            f"SELECT {', '.join(INNOVATION_COLUMNS)} FROM inventarisasi_inovasi WHERE id = %s",
            (new_id,),
        )
        created = cur.fetchone()
    return jsonify({"data": created}), 201


@app.put("/api/innovations/<int:item_id>")
@write_required
def update_innovation(item_id: int) -> tuple[Response, int] | Response:
    """Update an existing innovation record by id (enforcing Admin Kabupaten/Kota scope)."""
    cleaned, err = validate_innovation_payload(request.get_json(silent=True))
    if err or cleaned is None:
        return jsonify({"error": err or "Input tidak valid."}), 400

    scope = operator_satker_scope()

    with db.db_cursor(commit=True) as cur:
        cur.execute("SELECT id, nama_satker FROM inventarisasi_inovasi WHERE id = %s", (item_id,))
        existing = cur.fetchone()
        if not existing:
            return jsonify({"error": "Data inovasi tidak ditemukan."}), 404

        if scope and (existing["nama_satker"] != scope or cleaned["nama_satker"] != scope):
            return jsonify({"error": f"Admin Kabupaten/Kota hanya dapat mengubah inovasi milik {scope}."}), 403

        cur.execute(
            """
            UPDATE inventarisasi_inovasi SET
              nama_satker = %s,
              kategori_inovasi = %s,
              nama_inovasi = %s,
              deskripsi_inovasi = %s,
              manfaat_tujuan_inovasi = %s,
              pembuat_inovasi = %s,
              target_pengguna_inovasi = %s,
              waktu_mulai_pemberlakuan = %s,
              link_url_inovasi = %s,
              link_buku_pedoman = %s
            WHERE id = %s
            """,
            (
                cleaned["nama_satker"],
                cleaned["kategori_inovasi"],
                cleaned["nama_inovasi"],
                cleaned["deskripsi_inovasi"],
                cleaned["manfaat_tujuan_inovasi"],
                cleaned["pembuat_inovasi"],
                cleaned["target_pengguna_inovasi"],
                cleaned["waktu_mulai_pemberlakuan"],
                cleaned["link_url_inovasi"],
                cleaned["link_buku_pedoman"],
                item_id,
            ),
        )
        cur.execute(
            f"SELECT {', '.join(INNOVATION_COLUMNS)} FROM inventarisasi_inovasi WHERE id = %s",
            (item_id,),
        )
        updated = cur.fetchone()
    return jsonify({"data": updated})


@app.delete("/api/innovations/<int:item_id>")
@write_required
def delete_innovation(item_id: int) -> tuple[Response, int] | Response:
    """Delete an innovation record by id (enforcing Admin Kabupaten/Kota scope)."""
    scope = operator_satker_scope()
    with db.db_cursor(commit=True) as cur:
        cur.execute("SELECT id, nama_satker FROM inventarisasi_inovasi WHERE id = %s", (item_id,))
        existing = cur.fetchone()
        if not existing:
            return jsonify({"error": "Data inovasi tidak ditemukan."}), 404
        if scope and existing["nama_satker"] != scope:
            return jsonify({"error": f"Admin Kabupaten/Kota hanya dapat menghapus inovasi milik {scope}."}), 403

        cur.execute("DELETE FROM inventarisasi_inovasi WHERE id = %s", (item_id,))
    return jsonify({"ok": True, "id": item_id})


@app.get("/api/innovations/export")
def export_innovations_csv() -> Response:
    """Export filtered innovation records from MariaDB as UTF-8 BOM CSV."""
    filtered = query_filtered_innovations()
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\r\n")
    writer.writerow(INNOVATION_COLUMNS)
    for row in filtered:
        writer.writerow([row.get(col) if row.get(col) is not None else "" for col in INNOVATION_COLUMNS])

    csv_bytes = ("\ufeff" + buf.getvalue()).encode("utf-8")
    return Response(
        csv_bytes,
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="inventarisasi_inovasi_banten.csv"'},
    )


@app.get("/api/innovations/export.xlsx")
def export_innovations_xlsx() -> Response:
    """Export filtered innovation records as a styled Excel (.xlsx) workbook."""
    filtered = query_filtered_innovations()
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Inventarisasi Inovasi"

    header_fill = PatternFill(start_color="00529B", end_color="00529B", fill_type="solid")
    header_font = Font(bold=True, color="FFFFFF", size=11)
    thin_side = Side(style="thin", color="CBD5E1")
    cell_border = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

    ws.append(EXCEL_HEADERS)
    for col_idx in range(1, len(EXCEL_HEADERS) + 1):
        c = ws.cell(row=1, column=col_idx)
        c.fill = header_fill
        c.font = header_font
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        c.border = cell_border
    ws.row_dimensions[1].height = 26

    for r_idx, row in enumerate(filtered, start=2):
        vals = [row.get(col) if row.get(col) is not None else "" for col in INNOVATION_COLUMNS]
        ws.append(vals)
        for col_idx in range(1, len(INNOVATION_COLUMNS) + 1):
            c = ws.cell(row=r_idx, column=col_idx)
            c.border = cell_border
            c.alignment = Alignment(vertical="top", wrap_text=(col_idx in (4, 5, 6, 7, 8)))

    col_widths = [8, 26, 28, 36, 52, 52, 28, 26, 18, 34, 34]
    for idx, width in enumerate(col_widths, start=1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(idx)].width = width
    ws.freeze_panes = "A2"

    out = io.BytesIO()
    wb.save(out)
    out.seek(0)
    return Response(
        out.getvalue(),
        mimetype="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="inventarisasi_inovasi_banten.xlsx"'},
    )


@app.get("/api/users")
@admin_required
def list_users() -> Response:
    """List user accounts (username, role, satker) ordered alphabetically."""
    with db.db_cursor() as cur:
        cur.execute("SELECT `user`, `role`, `satker` FROM `user` ORDER BY `user` ASC")
        rows = cur.fetchall()
    return jsonify({"data": rows})


@app.post("/api/users")
@admin_required
def create_user() -> tuple[Response, int]:
    """Create a new user account with a hashed password and optional satker scope."""
    data = request.get_json(silent=True) or {}
    username = str(data.get("user") or "").strip()
    password = str(data.get("password") or "")
    role = str(data.get("role") or "").strip()
    satker_raw = str(data.get("satker") or "").strip()

    if not username or len(username) > 50:
        return jsonify({"error": "Username wajib diisi (maks. 50 karakter)."}), 400
    if len(password) < 4:
        return jsonify({"error": "Password minimal 4 karakter."}), 400
    if role not in VALID_ROLES:
        return jsonify({"error": "Role tidak valid."}), 400

    satker = satker_raw if role == "Admin Kabupaten/Kota" else None
    if role == "Admin Kabupaten/Kota" and satker not in VALID_SATKER:
        return jsonify({"error": "Satuan Kerja wajib dipilih untuk role Admin Kabupaten/Kota."}), 400

    try:
        with db.db_cursor(commit=True) as cur:
            cur.execute(
                "INSERT INTO `user` (`user`, `password`, `role`, `satker`) VALUES (%s, %s, %s, %s)",
                (username, db.hash_password(password), role, satker),
            )
    except pymysql.err.IntegrityError:
        return jsonify({"error": f"Username '{username}' sudah terdaftar."}), 409

    return jsonify({"data": {"user": username, "role": role, "satker": satker}}), 201


@app.put("/api/users/<string:username>")
@admin_required
def update_user(username: str) -> tuple[Response, int] | Response:
    """Update an existing user's username, role, satker scope, and optional password."""
    data = request.get_json(silent=True) or {}
    new_username = str(data.get("user") or username).strip()
    new_role = str(data.get("role") or "").strip()
    new_password = str(data.get("password") or "")
    satker_raw = str(data.get("satker") or "").strip()

    if not new_username or len(new_username) > 50:
        return jsonify({"error": "Username wajib diisi (maks. 50 karakter)."}), 400
    if new_role not in VALID_ROLES:
        return jsonify({"error": "Role tidak valid."}), 400
    if new_password and len(new_password) < 4:
        return jsonify({"error": "Password baru minimal 4 karakter."}), 400

    new_satker = satker_raw if new_role == "Admin Kabupaten/Kota" else None
    if new_role == "Admin Kabupaten/Kota" and new_satker not in VALID_SATKER:
        return jsonify({"error": "Satuan Kerja wajib dipilih untuk role Admin Kabupaten/Kota."}), 400

    with db.db_cursor(commit=True) as cur:
        cur.execute("SELECT `user`, `role` FROM `user` WHERE `user` = %s", (username,))
        existing = cur.fetchone()
        if not existing:
            return jsonify({"error": "Akun pengguna tidak ditemukan."}), 404

        if existing["role"] == "Admin Provinsi" and new_role != "Admin Provinsi":
            cur.execute("SELECT COUNT(*) AS cnt FROM `user` WHERE `role` = 'Admin Provinsi'")
            if int(cur.fetchone()["cnt"]) <= 1:
                return jsonify({"error": "Minimal harus tersisa satu Admin Provinsi."}), 400

        try:
            if new_password:
                cur.execute(
                    "UPDATE `user` SET `user` = %s, `password` = %s, `role` = %s, `satker` = %s WHERE `user` = %s",
                    (new_username, db.hash_password(new_password), new_role, new_satker, username),
                )
            else:
                cur.execute(
                    "UPDATE `user` SET `user` = %s, `role` = %s, `satker` = %s WHERE `user` = %s",
                    (new_username, new_role, new_satker, username),
                )
        except pymysql.err.IntegrityError:
            return jsonify({"error": f"Username '{new_username}' sudah digunakan."}), 409

    if session.get("user") == username:
        session["user"] = new_username
        session["role"] = new_role
        session["satker"] = new_satker

    return jsonify({"data": {"user": new_username, "role": new_role, "satker": new_satker}})


@app.delete("/api/users/<string:username>")
@admin_required
def delete_user(username: str) -> tuple[Response, int] | Response:
    """Delete a user account while protecting self and the last Admin Provinsi."""
    if session.get("user") == username:
        return jsonify({"error": "Tidak dapat menghapus akun yang sedang digunakan."}), 400

    with db.db_cursor(commit=True) as cur:
        cur.execute("SELECT `user`, `role` FROM `user` WHERE `user` = %s", (username,))
        existing = cur.fetchone()
        if not existing:
            return jsonify({"error": "Akun pengguna tidak ditemukan."}), 404

        if existing["role"] == "Admin Provinsi":
            cur.execute("SELECT COUNT(*) AS cnt FROM `user` WHERE `role` = 'Admin Provinsi'")
            if int(cur.fetchone()["cnt"]) <= 1:
                return jsonify({"error": "Minimal harus tersisa satu Admin Provinsi."}), 400

        cur.execute("DELETE FROM `user` WHERE `user` = %s", (username,))

    return jsonify({"ok": True, "user": username})


if __name__ == "__main__":
    db.init_db()
    port = int(os.getenv("FLASK_PORT", "5000"))
    app.run(host="127.0.0.1", port=port, debug=False)
