"""Database connection, password helpers, and safe schema initialization for inovasi36."""

from __future__ import annotations

import hmac
import os
from contextlib import contextmanager
from typing import Iterator

import pymysql
from dotenv import load_dotenv
from werkzeug.security import check_password_hash, generate_password_hash

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(BASE_DIR, ".env"))

DEFAULT_USERS = [
    ("admin3600", "123456", "Admin Provinsi", None),
    ("admin3601", "123456", "Admin Kabupaten/Kota", "BPS Kab. Pandeglang"),
    ("admin3602", "123456", "Admin Kabupaten/Kota", "BPS Kab. Lebak"),
    ("admin3603", "123456", "Admin Kabupaten/Kota", "BPS Kab. Tangerang"),
    ("admin3604", "123456", "Admin Kabupaten/Kota", "BPS Kab. Serang"),
    ("admin3671", "123456", "Admin Kabupaten/Kota", "BPS Kota Tangerang"),
    ("admin3672", "123456", "Admin Kabupaten/Kota", "BPS Kota Cilegon"),
    ("admin3673", "123456", "Admin Kabupaten/Kota", "BPS Kota Serang"),
    ("admin3674", "123456", "Admin Kabupaten/Kota", "BPS Kota Tangerang Selatan"),
]


def get_connection() -> pymysql.connections.Connection:
    """Create a new PyMySQL connection configured for UTF-8 MB4 DictCursor."""
    return pymysql.connect(
        host=os.getenv("DB_HOST", "127.0.0.1"),
        port=int(os.getenv("DB_PORT", "3306")),
        user=os.getenv("DB_USER", "root"),
        password=os.getenv("DB_PASSWORD", ""),
        database=os.getenv("DB_NAME", "inovasi36"),
        charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor,
        autocommit=False,
    )


@contextmanager
def db_cursor(commit: bool = False) -> Iterator[pymysql.cursors.DictCursor]:
    """Context manager yielding a DictCursor and managing transaction lifecycle."""
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            yield cur
        if commit:
            conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def hash_password(plain: str) -> str:
    """Hash a plaintext password using Werkzeug's default secure algorithm."""
    return generate_password_hash(plain)


def verify_password(stored: str, provided: str) -> bool:
    """Verify a password against a Werkzeug hash or legacy plaintext fallback."""
    if not stored:
        return False
    if stored.startswith(("scrypt:", "pbkdf2:")):
        return check_password_hash(stored, provided)
    return hmac.compare_digest(stored, provided)


def init_db() -> None:
    """Ensure tables exist, safely migrate user schema, and seed 9 default accounts if empty."""
    db_name = os.getenv("DB_NAME", "inovasi36")
    with db_cursor(commit=True) as cur:
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS `inventarisasi_inovasi` (
              `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
              `nama_satker` VARCHAR(100) NOT NULL,
              `kategori_inovasi` VARCHAR(100) NOT NULL,
              `nama_inovasi` VARCHAR(255) NOT NULL,
              `deskripsi_inovasi` TEXT NOT NULL,
              `manfaat_tujuan_inovasi` TEXT NOT NULL,
              `pembuat_inovasi` VARCHAR(255) NOT NULL,
              `target_pengguna_inovasi` VARCHAR(255) NOT NULL,
              `waktu_mulai_pemberlakuan` VARCHAR(50) NOT NULL,
              `link_url_inovasi` VARCHAR(500) NULL,
              `link_buku_pedoman` VARCHAR(500) NULL,
              PRIMARY KEY (`id`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci
            """
        )
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS `user` (
              `user` VARCHAR(50) NOT NULL,
              `password` VARCHAR(255) NOT NULL,
              `role` VARCHAR(50) NOT NULL,
              `satker` VARCHAR(100) NULL DEFAULT NULL,
              PRIMARY KEY (`user`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_uca1400_ai_ci
            """
        )
        cur.execute(
            """
            SELECT CHARACTER_MAXIMUM_LENGTH
            FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = %s
              AND TABLE_NAME = 'user'
              AND COLUMN_NAME = 'password'
            """,
            (db_name,),
        )
        col_row = cur.fetchone()
        if col_row and (col_row["CHARACTER_MAXIMUM_LENGTH"] or 0) < 255:
            cur.execute("ALTER TABLE `user` MODIFY COLUMN `password` VARCHAR(255) NOT NULL")

        cur.execute(
            """
            SELECT COLUMN_NAME
            FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = %s
              AND TABLE_NAME = 'user'
              AND COLUMN_NAME = 'satker'
            """,
            (db_name,),
        )
        if not cur.fetchone():
            cur.execute("ALTER TABLE `user` ADD COLUMN `satker` VARCHAR(100) NULL DEFAULT NULL")

        cur.execute(
            """
            SELECT CONSTRAINT_NAME
            FROM information_schema.TABLE_CONSTRAINTS
            WHERE TABLE_SCHEMA = %s
              AND TABLE_NAME = 'user'
              AND CONSTRAINT_TYPE = 'PRIMARY KEY'
            """,
            (db_name,),
        )
        if not cur.fetchone():
            cur.execute("ALTER TABLE `user` ADD PRIMARY KEY (`user`)")

        cur.execute("SELECT COUNT(*) AS cnt FROM `user`")
        cnt = int(cur.fetchone()["cnt"])
        if cnt == 0:
            seeded = [(u, hash_password(pw), role, satker) for (u, pw, role, satker) in DEFAULT_USERS]
            cur.executemany(
                "INSERT INTO `user` (`user`, `password`, `role`, `satker`) VALUES (%s, %s, %s, %s)",
                seeded,
            )
        else:
            cur.execute(
                "UPDATE `user` SET `role` = 'Admin Kabupaten/Kota' WHERE `role` = 'Operator Satker'"
            )
