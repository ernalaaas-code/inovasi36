const SATKER_LIST = [
  "BPS Provinsi Banten",
  "BPS Kab. Pandeglang",
  "BPS Kab. Lebak",
  "BPS Kab. Tangerang",
  "BPS Kab. Serang",
  "BPS Kota Tangerang",
  "BPS Kota Cilegon",
  "BPS Kota Serang",
  "BPS Kota Tangerang Selatan"
];

const MONTHS_ORDER = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember"
];

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

const state = {
  innovations: [],
  users: [],
  loaded: false,
  currentView: "dashboard",
  catalogMode: "table",
  currentUser: null,
  lastStats: null,
  chartFilter: { satker: null, kategori: null, bulan: null },
  catalogFilter: { search: "", satker: "", kategori: "", bulan: "", kelengkapan: "" },
  catalogSort: { field: "id", dir: "asc" },
  catalogPage: 1,
  catalogPageSize: 25,
  pendingDeleteId: null,
  pendingDeleteUser: null,
  detailId: null
};

function esc(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function setVisible(el, visible) {
  if (!el) return;
  el.hidden = !visible;
  el.classList.toggle("hidden", !visible);
}

async function apiFetch(url, options = {}) {
  const opts = {
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options
  };
  const res = await fetch(url, opts);
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    if (res.status === 401 && url !== "/api/auth/login" && url !== "/api/auth/me") {
      state.currentUser = null;
      syncRoleUI();
      openLoginScreen();
    }
    const err = new Error((body && body.error) || `Permintaan gagal (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return body;
}

function canWrite() {
  return Boolean(state.currentUser && (state.currentUser.role === "Admin Provinsi" || state.currentUser.role === "Admin Kabupaten/Kota"));
}

function isAdmin() {
  return Boolean(state.currentUser && state.currentUser.role === "Admin Provinsi");
}

function canEditItem(item) {
  if (!canWrite()) return false;
  if (isAdmin()) return true;
  if (state.currentUser.role === "Admin Kabupaten/Kota" && state.currentUser.satker) {
    return item.nama_satker === state.currentUser.satker;
  }
  return true;
}

function hasValidUrl(val) {
  if (!val) return false;
  const t = String(val).trim();
  return t !== "" && t !== "-";
}

function parseUrlItems(raw) {
  if (!hasValidUrl(raw)) return [];
  return String(raw)
    .split(";")
    .map(s => s.trim())
    .filter(s => s && s !== "-")
    .map(item => {
      const digits = item.replace(/\s+/g, "");
      if (/^0\d{8,13}$/.test(digits)) {
        return { label: "WA " + digits, href: "https://wa.me/62" + digits.slice(1), isPhone: true };
      }
      if (/^https?:\/\//i.test(item)) {
        return { label: item.replace(/^https?:\/\//i, ""), href: item, isPhone: false };
      }
      return { label: item, href: "https://" + item, isPhone: false };
    });
}

function showToast(message, type = "success") {
  const container = document.getElementById("toast-container");
  const el = document.createElement("div");
  const colors = {
    success: "bg-[#0F172A] text-white border-[#68B92E]",
    info: "bg-[#00529B] text-white border-sky-300",
    error: "bg-red-700 text-white border-red-400"
  };
  el.className = "pointer-events-auto rounded-xl border-l-4 px-4 py-3 text-xs font-medium shadow-lg flex items-center justify-between gap-3 transition-opacity " + (colors[type] || colors.success);
  el.innerHTML = "<span>" + esc(message) + "</span>";
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    setTimeout(() => el.remove(), 250);
  }, 3200);
}

function showTooltip(evt, html) {
  const tip = document.getElementById("chart-tooltip");
  tip.innerHTML = html;
  tip.classList.remove("hidden");
  const pad = 12;
  const x = Math.min(evt.clientX + pad, window.innerWidth - tip.offsetWidth - pad);
  const y = Math.max(evt.clientY - tip.offsetHeight - pad, pad);
  tip.style.left = x + "px";
  tip.style.top = y + "px";
}

function hideTooltip() {
  document.getElementById("chart-tooltip").classList.add("hidden");
}

function initSelectOptions() {
  const fSatker = document.getElementById("filter-satker");
  const formSatker = document.getElementById("form-satker");
  const userSatker = document.getElementById("user-form-satker");
  SATKER_LIST.forEach(s => {
    const opt = `<option value="${esc(s)}">${esc(s)}</option>`;
    fSatker.innerHTML += opt;
    formSatker.innerHTML += opt;
    userSatker.innerHTML += opt;
  });

  const fBulan = document.getElementById("filter-bulan");
  const formBulan = document.getElementById("form-bulan");
  MONTHS_ORDER.forEach(m => {
    const opt = `<option value="${esc(m)}">${esc(m)}</option>`;
    fBulan.innerHTML += opt;
    formBulan.innerHTML += opt;
  });
}

function toggleMobileSidebar(open) {
  const sb = document.getElementById("sidebar");
  const bd = document.getElementById("sidebar-backdrop");
  if (open) {
    sb.classList.remove("-translate-x-full");
    bd.classList.remove("hidden");
  } else {
    sb.classList.add("-translate-x-full");
    bd.classList.add("hidden");
  }
}

function toggleMobileFilters() {
  const wrap = document.getElementById("catalog-filters-wrap");
  wrap.classList.toggle("hidden");
  wrap.classList.toggle("grid");
}

function openLoginScreen(stats = null) {
  const s = stats || state.lastStats || {
    total: state.innovations.length,
    satker_active: new Set(state.innovations.map(x => x.nama_satker)).size,
    app_count: state.innovations.filter(x => x.kategori_inovasi === "Aplikasi/Sistem Informasi").length
  };
  document.getElementById("login-stat-total").textContent = String(s.total ?? 0);
  document.getElementById("login-stat-satker").textContent = `${s.satker_active ?? 0} / 9`;
  document.getElementById("login-stat-app").textContent = String(s.app_count ?? 0);
  setVisible(document.getElementById("login-error"), false);
  setVisible(document.getElementById("app-shell"), false);
  setVisible(document.getElementById("login-view"), true);
}

function closeLoginScreen() {
  setVisible(document.getElementById("login-view"), false);
  setVisible(document.getElementById("app-shell"), true);
  const target = (state.currentView === "users" && !isAdmin()) ? "dashboard" : (state.currentView || "dashboard");
  navigateTo(target);
}

function navigateTo(view) {
  if (view === "users" && !isAdmin()) {
    view = "dashboard";
  }
  state.currentView = view;
  toggleMobileSidebar(false);
  hideTooltip();

  setVisible(document.getElementById("login-view"), false);
  setVisible(document.getElementById("app-shell"), true);

  ["dashboard", "catalog", "users"].forEach(v => {
    setVisible(document.getElementById("view-" + v), v === view);
  });

  document.querySelectorAll(".nav-btn").forEach(btn => {
    const active = btn.dataset.nav === view;
    btn.className = "nav-btn w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors " +
      (active ? "bg-[#00529B] text-white shadow-xs" : "text-[#475569] hover:bg-slate-100 hover:text-[#0F172A]");
  });

  const titles = {
    dashboard: ["Dashboard Analitik Inovasi", "Inventarisasi Inovasi BPS Provinsi Banten"],
    catalog: ["Katalog Data Inovasi", "Cari, urutkan, filter, dan ekspor data inovasi BPS se-Banten"],
    users: ["Manajemen Pengguna", "Kelola akun dan cakupan satker pengguna"]
  };
  document.getElementById("page-title").textContent = titles[view][0];
  document.getElementById("page-subtitle").textContent = titles[view][1];

  if (state.loaded) {
    renderAll();
  }
}

function syncRoleUI() {
  const openLoginBtn = document.getElementById("btn-open-login");
  const addBtn = document.getElementById("btn-add-innovation");
  const adminNav = document.getElementById("nav-admin-section");
  const permHint = document.getElementById("role-permission-hint");
  const headerUserBar = document.getElementById("header-user-bar");
  const headerUserLabel = document.getElementById("header-user-label");

  if (!state.currentUser) {
    setVisible(openLoginBtn, true);
    setVisible(addBtn, false);
    setVisible(adminNav, false);
    setVisible(headerUserBar, false);
    if (permHint) permHint.textContent = "";
    return;
  }

  setVisible(openLoginBtn, false);
  setVisible(addBtn, canWrite());
  setVisible(adminNav, isAdmin());

  const scopeSuffix = state.currentUser.role === "Admin Kabupaten/Kota" && state.currentUser.satker
    ? ` (${state.currentUser.satker})`
    : "";
  headerUserLabel.textContent = `${state.currentUser.user} · ${state.currentUser.role}${scopeSuffix}`;
  setVisible(headerUserBar, true);
}

function toggleLoginPassword() {
  const inp = document.getElementById("login-password");
  inp.type = inp.type === "password" ? "text" : "password";
}

async function handleLoginSubmit(evt) {
  evt.preventDefault();
  const uname = document.getElementById("login-username").value.trim();
  const pwd = document.getElementById("login-password").value;
  const errBox = document.getElementById("login-error");
  const btn = document.getElementById("btn-login-submit");

  setVisible(errBox, false);
  btn.disabled = true;
  try {
    const user = await apiFetch("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ user: uname, password: pwd })
    });
    state.currentUser = user;
    syncRoleUI();
    await loadAllData();
    navigateTo(state.currentView || "dashboard");
    showToast(`Selamat datang, ${user.user} (${user.role})`, "success");
  } catch (err) {
    setVisible(errBox, true);
    document.getElementById("login-error-text").textContent = err.message;
  } finally {
    btn.disabled = false;
  }
}

async function logoutUser() {
  try {
    await apiFetch("/api/auth/logout", { method: "POST" });
  } catch {
    // proceed to reset client state regardless
  }
  state.currentUser = null;
  state.users = [];
  document.getElementById("login-password").value = "";
  syncRoleUI();
  const nextView = state.currentView === "users" ? "dashboard" : (state.currentView || "dashboard");
  navigateTo(nextView);
  showToast("Anda telah keluar", "info");
}

async function loadAllData() {
  const invRes = await apiFetch("/api/innovations");
  state.innovations = invRes.data || [];

  if (isAdmin()) {
    const usrRes = await apiFetch("/api/users");
    state.users = usrRes.data || [];
  } else {
    state.users = [];
  }
  state.loaded = true;
}

function getDashboardFiltered() {
  return state.innovations.filter(item => {
    if (state.chartFilter.satker && item.nama_satker !== state.chartFilter.satker) return false;
    if (state.chartFilter.kategori && item.kategori_inovasi !== state.chartFilter.kategori) return false;
    if (state.chartFilter.bulan && item.waktu_mulai_pemberlakuan !== state.chartFilter.bulan) return false;
    return true;
  });
}

function toggleChartFilter(key, value) {
  state.chartFilter[key] = state.chartFilter[key] === value ? null : value;
  renderDashboard();
}

function clearChartFilter() {
  state.chartFilter = { satker: null, kategori: null, bulan: null };
  renderDashboard();
}

function openFilteredCatalog() {
  state.catalogFilter.satker = state.chartFilter.satker || "";
  state.catalogFilter.kategori = state.chartFilter.kategori || "";
  state.catalogFilter.bulan = state.chartFilter.bulan || "";
  state.catalogPage = 1;

  document.getElementById("filter-satker").value = state.catalogFilter.satker;
  document.getElementById("filter-kategori").value = state.catalogFilter.kategori;
  document.getElementById("filter-bulan").value = state.catalogFilter.bulan;
  navigateTo("catalog");
}

function renderDashboard() {
  const filtered = getDashboardFiltered();
  const total = filtered.length;
  const appCount = filtered.filter(x => x.kategori_inovasi === "Aplikasi/Sistem Informasi").length;

  const activeParts = [];
  if (state.chartFilter.satker) activeParts.push("Satker: " + state.chartFilter.satker);
  if (state.chartFilter.kategori) activeParts.push("Kategori: " + state.chartFilter.kategori);
  if (state.chartFilter.bulan) activeParts.push("Bulan: " + state.chartFilter.bulan);
  const banner = document.getElementById("cross-filter-banner");
  if (activeParts.length > 0) {
    setVisible(banner, true);
    document.getElementById("cross-filter-label").textContent = activeParts.join(" · ");
  } else {
    setVisible(banner, false);
  }

  const appPct = total ? ((appCount / total) * 100).toFixed(1).replace(".", ",") : "0,0";
  document.getElementById("kategori-ratio-note").textContent = appPct + "%";

  renderSatkerChart(filtered);
  renderKategoriChart(filtered);
  renderBulanChart(filtered);
  renderSpotlight(filtered);
}

function renderSatkerChart(filtered) {
  const container = document.getElementById("chart-satker");
  const counts = SATKER_LIST.map(s => {
    const rows = filtered.filter(r => r.nama_satker === s);
    const app = rows.filter(r => r.kategori_inovasi === "Aplikasi/Sistem Informasi").length;
    const non = rows.length - app;
    return { satker: s, short: s.replace("BPS ", ""), app, non, total: rows.length };
  }).sort((a, b) => b.total - a.total || a.satker.localeCompare(b.satker));

  const maxVal = Math.max(1, ...counts.map(c => c.total));
  const w = 560, labelW = 165, rightPad = 42, barAreaW = w - labelW - rightPad;
  const rowH = 24, topPad = 4, h = topPad + counts.length * rowH + 4;

  let svg = `<svg viewBox="0 0 ${w} ${h}" class="w-full min-w-[420px] h-auto select-none" role="img" aria-label="Grafik Sebaran Inovasi per Satker">`;
  for (let g = 0; g <= maxVal; g++) {
    const gx = labelW + (g / maxVal) * barAreaW;
    svg += `<line x1="${gx}" y1="2" x2="${gx}" y2="${h - 4}" stroke="#E2E8F0" stroke-dasharray="3 3" />`;
  }

  counts.forEach((c, idx) => {
    const y = topPad + idx * rowH;
    const barY = y + 4;
    const barH = 15;
    const appW = (c.app / maxVal) * barAreaW;
    const nonW = (c.non / maxVal) * barAreaW;
    const isDim = state.chartFilter.satker && state.chartFilter.satker !== c.satker;
    const opacity = isDim ? "0.35" : "1";

    svg += `<g class="cursor-pointer" style="opacity:${opacity}" onclick="toggleChartFilter('satker','${esc(c.satker)}')"
      onmousemove="showTooltip(event, '<strong>${esc(c.satker)}</strong><br/>Aplikasi/SI: ${c.app}<br/>Non-Aplikasi: ${c.non}<br/>Total: ${c.total}')"
      onmouseleave="hideTooltip()">`;
    svg += `<rect x="0" y="${y}" width="${w}" height="${rowH}" fill="transparent" />`;
    svg += `<text x="${labelW - 10}" y="${barY + 12}" text-anchor="end" font-size="12" font-weight="${state.chartFilter.satker === c.satker ? '700' : '500'}" fill="#0F172A">${esc(c.short)}</text>`;
    svg += `<rect x="${labelW}" y="${barY}" width="${barAreaW}" height="${barH}" rx="4" fill="#F1F5F9" />`;
    if (appW > 0) {
      svg += `<rect x="${labelW}" y="${barY}" width="${appW}" height="${barH}" rx="${nonW > 0 ? 0 : 4}" fill="#00529B" />`;
    }
    if (nonW > 0) {
      svg += `<rect x="${labelW + appW}" y="${barY}" width="${nonW}" height="${barH}" rx="0" fill="#F7941D" />`;
    }
    svg += `<text x="${labelW + appW + nonW + 8}" y="${barY + 12}" font-size="12" font-weight="700" fill="#0F172A">${c.total}</text>`;
    svg += `</g>`;
  });

  svg += `</svg>`;
  container.innerHTML = svg;
}

function renderKategoriChart(filtered) {
  const container = document.getElementById("chart-kategori");
  const total = filtered.length;
  const app = filtered.filter(r => r.kategori_inovasi === "Aplikasi/Sistem Informasi").length;
  const non = total - app;

  const size = 148, cx = 74, cy = 74, r = 54, strokeW = 19;
  const circ = 2 * Math.PI * r;
  const appLen = total > 0 ? (app / total) * circ : 0;
  const nonLen = total > 0 ? (non / total) * circ : 0;

  const appDim = state.chartFilter.kategori && state.chartFilter.kategori !== "Aplikasi/Sistem Informasi" ? 0.3 : 1;
  const nonDim = state.chartFilter.kategori && state.chartFilter.kategori !== "Non-Aplikasi/Sistem Informasi" ? 0.3 : 1;

  let svg = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" class="shrink-0 select-none" role="img" aria-label="Proporsi Kategori Inovasi">`;
  svg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#F1F5F9" stroke-width="${strokeW}" />`;
  if (app > 0) {
    svg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#00529B" stroke-width="${strokeW}" stroke-dasharray="${appLen} ${circ}" transform="rotate(-90 ${cx} ${cy})" style="opacity:${appDim};cursor:pointer"
      onclick="toggleChartFilter('kategori','Aplikasi/Sistem Informasi')"
      onmousemove="showTooltip(event, '<strong>Aplikasi/Sistem Informasi</strong><br/>${app} inovasi (${total ? ((app / total) * 100).toFixed(1) : 0}%)')"
      onmouseleave="hideTooltip()" />`;
  }
  if (non > 0) {
    svg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#F7941D" stroke-width="${strokeW}" stroke-dasharray="${nonLen} ${circ}" stroke-dashoffset="${-appLen}" transform="rotate(-90 ${cx} ${cy})" style="opacity:${nonDim};cursor:pointer"
      onclick="toggleChartFilter('kategori','Non-Aplikasi/Sistem Informasi')"
      onmousemove="showTooltip(event, '<strong>Non-Aplikasi/Sistem Informasi</strong><br/>${non} inovasi (${total ? ((non / total) * 100).toFixed(1) : 0}%)')"
      onmouseleave="hideTooltip()" />`;
  }
  svg += `<text x="${cx}" y="${cy - 1}" text-anchor="middle" font-size="22" font-weight="700" fill="#0F172A">${total}</text>`;
  svg += `<text x="${cx}" y="${cy + 15}" text-anchor="middle" font-size="12" fill="#475569">Inovasi</text>`;
  svg += `</svg>`;

  const appPct = total ? ((app / total) * 100).toFixed(1).replace(".", ",") : "0,0";
  const nonPct = total ? ((non / total) * 100).toFixed(1).replace(".", ",") : "0,0";

  const legend = `
    <div class="space-y-2 w-full max-w-[210px]">
      <button type="button" onclick="toggleChartFilter('kategori','Aplikasi/Sistem Informasi')"
        class="w-full text-left rounded-xl border ${state.chartFilter.kategori === 'Aplikasi/Sistem Informasi' ? 'border-[#00529B] bg-sky-50' : 'border-[#E2E8F0] hover:bg-slate-50'} px-3 py-2 transition-colors">
        <div class="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
          <span class="flex items-center gap-2"><span class="w-2.5 h-2.5 rounded-full bg-[#00529B]"></span>Aplikasi/SI</span>
          <span class="tabular-nums">${app} (${appPct}%)</span>
        </div>
      </button>
      <button type="button" onclick="toggleChartFilter('kategori','Non-Aplikasi/Sistem Informasi')"
        class="w-full text-left rounded-xl border ${state.chartFilter.kategori === 'Non-Aplikasi/Sistem Informasi' ? 'border-[#F7941D] bg-amber-50' : 'border-[#E2E8F0] hover:bg-slate-50'} px-3 py-2 transition-colors">
        <div class="flex items-center justify-between text-xs font-semibold text-[#0F172A]">
          <span class="flex items-center gap-2"><span class="w-2.5 h-2.5 rounded-full bg-[#F7941D]"></span>Non-Aplikasi</span>
          <span class="tabular-nums">${non} (${nonPct}%)</span>
        </div>
      </button>
    </div>
  `;

  container.innerHTML = svg + legend;
}

function renderBulanChart(filtered) {
  const container = document.getElementById("chart-bulan");
  const data = MONTHS_ORDER.map((m, idx) => ({
    bulan: m,
    short: MONTHS_SHORT[idx],
    count: filtered.filter(r => r.waktu_mulai_pemberlakuan === m).length
  }));
  const maxVal = Math.max(1, ...data.map(d => d.count));

  const w = 580, h = 158, padL = 20, padR = 14, padT = 20, padB = 24;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const colW = plotW / 12;

  let svg = `<svg viewBox="0 0 ${w} ${h}" class="w-full min-w-[440px] h-auto select-none" role="img" aria-label="Tren Mulai Pemberlakuan per Bulan">`;
  svg += `<line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#CBD5E1" stroke-width="1" />`;

  data.forEach((d, idx) => {
    const barW = Math.min(26, colW * 0.6);
    const cx = padL + idx * colW + colW / 2;
    const x = cx - barW / 2;
    const barH = d.count > 0 ? Math.max(8, (d.count / maxVal) * plotH) : 0;
    const y = padT + plotH - barH;
    const active = state.chartFilter.bulan === d.bulan;
    const dim = state.chartFilter.bulan && !active;
    const fill = active ? "#00529B" : (d.count > 0 ? "#68B92E" : "#E2E8F0");

    svg += `<g class="cursor-pointer" style="opacity:${dim ? 0.35 : 1}" onclick="toggleChartFilter('bulan','${esc(d.bulan)}')"
      onmousemove="showTooltip(event, '<strong>Bulan ${esc(d.bulan)}</strong><br/>${d.count} inovasi mulai berlaku')"
      onmouseleave="hideTooltip()">`;
    svg += `<rect x="${padL + idx * colW}" y="0" width="${colW}" height="${h}" fill="transparent" />`;
    if (d.count > 0) {
      svg += `<rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="4" fill="${fill}" />`;
      svg += `<text x="${cx}" y="${y - 5}" text-anchor="middle" font-size="12" font-weight="700" fill="#0F172A">${d.count}</text>`;
    } else {
      svg += `<rect x="${x}" y="${padT + plotH - 3}" width="${barW}" height="3" rx="1.5" fill="#E2E8F0" />`;
    }
    svg += `<text x="${cx}" y="${h - 6}" text-anchor="middle" font-size="12" font-weight="${active ? '700' : '500'}" fill="${active ? '#00529B' : '#475569'}">${d.short}</text>`;
    svg += `</g>`;
  });

  svg += `</svg>`;
  container.innerHTML = svg;
}

function renderSpotlight(filtered) {
  const container = document.getElementById("dashboard-spotlight");
  document.getElementById("spotlight-subtitle").textContent = filtered.length === state.innovations.length
    ? `Menampilkan 3 dari ${filtered.length} inovasi`
    : `Menampilkan ${Math.min(3, filtered.length)} dari ${filtered.length} hasil filter`;

  if (filtered.length === 0) {
    container.innerHTML = `<div class="py-6 text-center text-xs text-[#475569]">Tidak ada inovasi yang cocok dengan filter grafik saat ini.</div>`;
    return;
  }

  container.innerHTML = filtered.slice(0, 3).map(item => {
    const isApp = item.kategori_inovasi === "Aplikasi/Sistem Informasi";
    return `
      <div class="py-2 flex items-center justify-between gap-2.5">
        <div class="min-w-0">
          <div class="flex items-center gap-1.5 mb-0.5">
            <span class="px-1.5 py-0.5 rounded text-xs font-semibold shrink-0 ${isApp ? 'bg-sky-50 text-[#00529B]' : 'bg-amber-50 text-[#C2410C]'}">${isApp ? 'Aplikasi' : 'Non-App'}</span>
            <span class="text-xs text-[#475569] truncate">${esc(item.nama_satker)} · ${esc(item.waktu_mulai_pemberlakuan)}</span>
          </div>
          <p class="text-xs font-semibold text-[#0F172A] truncate">${esc(item.nama_inovasi)}</p>
        </div>
        <button type="button" onclick="openDetailModal(${item.id})"
          class="shrink-0 rounded-lg border border-[#CBD5E1] hover:border-[#00529B] hover:text-[#00529B] px-2.5 py-1 text-xs font-semibold text-[#475569] transition-colors">
          Detail
        </button>
      </div>
    `;
  }).join("");
}

function getCatalogFilteredAndSorted() {
  const q = state.catalogFilter.search.trim().toLowerCase();
  const filtered = state.innovations.filter(item => {
    if (state.catalogFilter.satker && item.nama_satker !== state.catalogFilter.satker) return false;
    if (state.catalogFilter.kategori && item.kategori_inovasi !== state.catalogFilter.kategori) return false;
    if (state.catalogFilter.bulan && item.waktu_mulai_pemberlakuan !== state.catalogFilter.bulan) return false;
    if (state.catalogFilter.kelengkapan === "has_url" && !hasValidUrl(item.link_url_inovasi)) return false;
    if (state.catalogFilter.kelengkapan === "has_doc" && !hasValidUrl(item.link_buku_pedoman)) return false;
    if (state.catalogFilter.kelengkapan === "no_doc" && hasValidUrl(item.link_buku_pedoman)) return false;
    if (q) {
      const hay = [
        item.nama_satker, item.kategori_inovasi, item.nama_inovasi,
        item.deskripsi_inovasi, item.manfaat_tujuan_inovasi,
        item.pembuat_inovasi, item.target_pengguna_inovasi, item.waktu_mulai_pemberlakuan
      ].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const { field, dir } = state.catalogSort;
  const factor = dir === "asc" ? 1 : -1;
  return filtered.sort((a, b) => {
    if (field === "id") return (a.id - b.id) * factor;
    if (field === "waktu_mulai_pemberlakuan") {
      const ia = MONTHS_ORDER.indexOf(a.waktu_mulai_pemberlakuan);
      const ib = MONTHS_ORDER.indexOf(b.waktu_mulai_pemberlakuan);
      return ((ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)) * factor;
    }
    return String(a[field] || "").localeCompare(String(b[field] || ""), "id") * factor;
  });
}

function toggleCatalogSort(field) {
  if (state.catalogSort.field === field) {
    state.catalogSort.dir = state.catalogSort.dir === "asc" ? "desc" : "asc";
  } else {
    state.catalogSort = { field, dir: "asc" };
  }
  state.catalogPage = 1;
  renderCatalog();
}

function handlePageSizeChange(val) {
  state.catalogPageSize = val === "all" ? 0 : Number(val);
  state.catalogPage = 1;
  renderCatalog();
}

function goToCatalogPage(page) {
  state.catalogPage = page;
  renderCatalog();
}

function handleCatalogFilterChange() {
  state.catalogFilter.search = document.getElementById("catalog-search").value;
  state.catalogFilter.satker = document.getElementById("filter-satker").value;
  state.catalogFilter.kategori = document.getElementById("filter-kategori").value;
  state.catalogFilter.bulan = document.getElementById("filter-bulan").value;
  state.catalogFilter.kelengkapan = document.getElementById("filter-kelengkapan").value;
  state.catalogPage = 1;
  renderCatalog();
}

function resetCatalogFilters() {
  state.catalogFilter = { search: "", satker: "", kategori: "", bulan: "", kelengkapan: "" };
  state.catalogPage = 1;
  document.getElementById("catalog-search").value = "";
  document.getElementById("filter-satker").value = "";
  document.getElementById("filter-kategori").value = "";
  document.getElementById("filter-bulan").value = "";
  document.getElementById("filter-kelengkapan").value = "";
  renderCatalog();
}

function setCatalogMode(mode) {
  state.catalogMode = mode;
  renderCatalog();
}

function renderChips(str, maxChips = 2) {
  const parts = String(str || "").split(";").map(s => s.trim()).filter(Boolean);
  const shown = parts.slice(0, maxChips);
  const extra = parts.length - shown.length;
  let html = shown.map(p => `<span class="inline-block rounded-md bg-slate-100 text-[#334155] px-2 py-0.5 text-xs">${esc(p)}</span>`).join(" ");
  if (extra > 0) html += ` <span class="inline-block rounded-md bg-slate-200 text-[#475569] px-1.5 py-0.5 text-xs font-medium">+${extra}</span>`;
  return html;
}

function renderLinksCell(item) {
  const urls = parseUrlItems(item.link_url_inovasi);
  const hasDoc = hasValidUrl(item.link_buku_pedoman);
  let out = `<div class="flex flex-wrap gap-1.5">`;
  if (urls.length > 0) {
    urls.forEach((u, i) => {
      const text = u.isPhone ? u.label : (urls.length > 1 ? `Tautan ${i + 1}` : "Buka URL");
      out += `<a href="${esc(u.href)}" target="_blank" rel="noopener noreferrer"
        class="inline-flex items-center gap-1 rounded-md bg-sky-50 hover:bg-sky-100 text-[#00529B] px-2 py-1 text-xs font-semibold transition-colors">
        <span>${esc(text)}</span>
      </a>`;
    });
  } else {
    out += `<span class="inline-flex items-center rounded-md bg-slate-100 text-slate-500 px-2 py-1 text-xs">Tanpa URL</span>`;
  }
  if (hasDoc) {
    out += `<a href="${esc(item.link_buku_pedoman)}" target="_blank" rel="noopener noreferrer"
      class="inline-flex items-center gap-1 rounded-md bg-emerald-50 hover:bg-emerald-100 text-[#15803D] px-2 py-1 text-xs font-semibold transition-colors">
      Pedoman
    </a>`;
  }
  out += `</div>`;
  return out;
}

function updateSortIndicators() {
  ["id", "nama_satker", "nama_inovasi", "waktu_mulai_pemberlakuan"].forEach(f => {
    const el = document.getElementById("sort-ind-" + f);
    if (!el) return;
    if (state.catalogSort.field === f) {
      el.textContent = state.catalogSort.dir === "asc" ? "↑" : "↓";
      el.className = "text-[#00529B] font-bold";
    } else {
      el.textContent = "↕";
      el.className = "text-slate-400";
    }
  });
}

function renderPagination(totalRows, totalPages, startIdx, endIdx) {
  const rangeEl = document.getElementById("catalog-page-range");
  const btnsEl = document.getElementById("catalog-page-buttons");

  if (totalRows === 0) {
    rangeEl.textContent = "0 baris";
    btnsEl.innerHTML = "";
    return;
  }

  rangeEl.textContent = `· Menampilkan ${startIdx + 1}–${endIdx} dari ${totalRows}`;
  if (totalPages <= 1) {
    btnsEl.innerHTML = `<span class="text-xs text-[#475569] px-2">Halaman 1 / 1</span>`;
    return;
  }

  const p = state.catalogPage;
  let html = `<button type="button" ${p <= 1 ? "disabled" : ""} onclick="goToCatalogPage(${p - 1})"
    class="rounded-lg border border-[#CBD5E1] px-2.5 py-1 text-xs font-semibold text-[#475569] hover:bg-slate-50 disabled:opacity-40">Sebelumnya</button>`;

  for (let i = 1; i <= totalPages; i++) {
    const active = i === p;
    html += `<button type="button" onclick="goToCatalogPage(${i})"
      class="rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums ${active ? 'bg-[#00529B] text-white' : 'border border-[#CBD5E1] text-[#475569] hover:bg-slate-50'}">${i}</button>`;
  }

  html += `<button type="button" ${p >= totalPages ? "disabled" : ""} onclick="goToCatalogPage(${p + 1})"
    class="rounded-lg border border-[#CBD5E1] px-2.5 py-1 text-xs font-semibold text-[#475569] hover:bg-slate-50 disabled:opacity-40">Berikutnya</button>`;
  btnsEl.innerHTML = html;
}

function renderCatalog() {
  const allRows = getCatalogFilteredAndSorted();
  document.getElementById("nav-badge-count").textContent = String(state.innovations.length);
  document.getElementById("catalog-showing-count").textContent = String(allRows.length);
  document.getElementById("catalog-total-count").textContent = String(state.innovations.length);
  updateSortIndicators();

  const pageSize = state.catalogPageSize > 0 ? state.catalogPageSize : Math.max(1, allRows.length);
  const totalPages = Math.max(1, Math.ceil(allRows.length / pageSize));
  if (state.catalogPage > totalPages) state.catalogPage = totalPages;
  const startIdx = (state.catalogPage - 1) * pageSize;
  const endIdx = Math.min(allRows.length, startIdx + pageSize);
  const rows = allRows.slice(startIdx, endIdx);

  renderPagination(allRows.length, totalPages, startIdx, endIdx);

  const isTable = state.catalogMode === "table";
  document.getElementById("btn-mode-table").className = "px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors " + (isTable ? "bg-white text-[#00529B] shadow-xs" : "text-[#475569]");
  document.getElementById("btn-mode-cards").className = "px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors " + (!isTable ? "bg-white text-[#00529B] shadow-xs" : "text-[#475569]");

  const tableWrap = document.getElementById("catalog-table-wrap");
  const cardsWrap = document.getElementById("catalog-cards-wrap");
  setVisible(tableWrap, isTable);
  setVisible(cardsWrap, !isTable);

  const tbody = document.getElementById("catalog-table-body");
  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="py-12 text-center text-sm text-[#475569]">Tidak ada data inovasi yang sesuai dengan pencarian/filter.</td></tr>`;
    cardsWrap.innerHTML = `<div class="col-span-full bg-white rounded-2xl border border-[#E2E8F0] p-10 text-center text-sm text-[#475569]">Tidak ada data inovasi yang sesuai dengan pencarian/filter.</div>`;
    return;
  }

  tbody.innerHTML = rows.map(item => {
    const isApp = item.kategori_inovasi === "Aplikasi/Sistem Informasi";
    const editable = canEditItem(item);
    return `
      <tr class="hover:bg-slate-50/80 transition-colors align-top">
        <td class="py-3.5 px-4 text-xs font-mono text-slate-500 tabular-nums">#${item.id}</td>
        <td class="py-3.5 px-4 text-xs font-semibold text-[#0F172A]">${esc(item.nama_satker)}</td>
        <td class="py-3.5 px-4">
          <div class="font-semibold text-[#0F172A] leading-snug">${esc(item.nama_inovasi)}</div>
          <div class="mt-1 flex flex-wrap items-center gap-1.5">
            <span class="inline-block px-2 py-0.5 rounded-md text-xs font-semibold ${isApp ? 'bg-sky-50 text-[#00529B]' : 'bg-amber-50 text-[#C2410C]'}">${esc(item.kategori_inovasi)}</span>
          </div>
          <p class="mt-1.5 text-xs text-[#475569] line-clamp-2">${esc(item.deskripsi_inovasi)}</p>
        </td>
        <td class="py-3.5 px-4 space-y-1.5">
          <div class="flex flex-wrap gap-1">${renderChips(item.pembuat_inovasi, 2)}</div>
          <div class="text-xs text-[#475569]">Target: ${esc(item.target_pengguna_inovasi)}</div>
        </td>
        <td class="py-3.5 px-4 text-xs font-medium text-[#0F172A]">${esc(item.waktu_mulai_pemberlakuan)}</td>
        <td class="py-3.5 px-4">${renderLinksCell(item)}</td>
        <td class="py-3.5 px-4 text-right whitespace-nowrap">
          <div class="inline-flex items-center gap-1">
            <button type="button" onclick="openDetailModal(${item.id})" class="rounded-lg border border-[#CBD5E1] hover:border-[#00529B] hover:text-[#00529B] px-2.5 py-1.5 text-xs font-semibold text-[#475569]">Detail</button>
            ${editable ? `
              <button type="button" onclick="openFormModal(${item.id})" title="Edit" class="rounded-lg border border-[#CBD5E1] hover:border-[#00529B] hover:text-[#00529B] p-1.5 text-[#475569]">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>
              </button>
              <button type="button" onclick="openDeleteModal(${item.id})" title="Hapus" class="rounded-lg border border-[#CBD5E1] hover:border-red-600 hover:text-red-600 p-1.5 text-[#475569]">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
              </button>
            ` : ""}
          </div>
        </td>
      </tr>
    `;
  }).join("");

  cardsWrap.innerHTML = rows.map(item => {
    const isApp = item.kategori_inovasi === "Aplikasi/Sistem Informasi";
    const editable = canEditItem(item);
    return `
      <article class="bg-white rounded-2xl border border-[#E2E8F0] p-5 flex flex-col justify-between gap-4 hover:border-[#00529B]/50 transition-colors">
        <div>
          <div class="flex items-center justify-between gap-2 mb-2">
            <span class="px-2.5 py-0.5 rounded-md text-xs font-semibold ${isApp ? 'bg-sky-50 text-[#00529B]' : 'bg-amber-50 text-[#C2410C]'}">${isApp ? 'Aplikasi/SI' : 'Non-Aplikasi'}</span>
            <span class="text-xs font-medium text-[#475569]">${esc(item.waktu_mulai_pemberlakuan)}</span>
          </div>
          <p class="text-xs font-semibold text-[#00529B]">${esc(item.nama_satker)}</p>
          <h3 class="mt-1 text-base font-bold text-[#0F172A] leading-snug line-clamp-2">${esc(item.nama_inovasi)}</h3>
          <p class="mt-2 text-xs text-[#475569] leading-relaxed line-clamp-3">${esc(item.deskripsi_inovasi)}</p>
          <div class="mt-3 flex flex-wrap gap-1">${renderChips(item.pembuat_inovasi, 2)}</div>
        </div>
        <div class="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
          <div class="min-w-0">${renderLinksCell(item)}</div>
          <div class="flex items-center gap-1 shrink-0">
            <button type="button" onclick="openDetailModal(${item.id})" class="rounded-lg border border-[#CBD5E1] hover:border-[#00529B] hover:text-[#00529B] px-2.5 py-1.5 text-xs font-semibold text-[#475569]">Detail</button>
            ${editable ? `<button type="button" onclick="openFormModal(${item.id})" class="rounded-lg border border-[#CBD5E1] hover:border-[#00529B] hover:text-[#00529B] px-2.5 py-1.5 text-xs font-semibold text-[#475569]">Edit</button>` : ""}
          </div>
        </div>
      </article>
    `;
  }).join("");
}

function openDetailModal(id) {
  const item = state.innovations.find(x => x.id === id);
  if (!item) return;
  state.detailId = id;
  const isApp = item.kategori_inovasi === "Aplikasi/Sistem Informasi";

  document.getElementById("detail-badges").innerHTML = `
    <span class="px-2.5 py-0.5 rounded-md text-xs font-semibold ${isApp ? 'bg-sky-50 text-[#00529B]' : 'bg-amber-50 text-[#C2410C]'}">${esc(item.kategori_inovasi)}</span>
    <span class="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-slate-100 text-[#0F172A]">${esc(item.nama_satker)}</span>
    <span class="px-2.5 py-0.5 rounded-md text-xs font-medium bg-emerald-50 text-[#15803D]">Mulai ${esc(item.waktu_mulai_pemberlakuan)}</span>
  `;
  document.getElementById("detail-title").textContent = item.nama_inovasi;

  const urls = parseUrlItems(item.link_url_inovasi);
  const urlHtml = urls.length > 0
    ? urls.map(u => `<a href="${esc(u.href)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 px-3 py-1.5 text-xs font-semibold text-[#00529B] break-all">${esc(u.label)} &nearr;</a>`).join(" ")
    : `<span class="text-xs text-slate-500">Belum tersedia</span>`;

  const docHtml = hasValidUrl(item.link_buku_pedoman)
    ? `<a href="${esc(item.link_buku_pedoman)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-[#15803D] break-all">Buka Buku Pedoman (Google Drive) &nearr;</a>`
    : `<span class="text-xs text-slate-500">Belum tersedia</span>`;

  document.getElementById("detail-body").innerHTML = `
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-slate-50 border border-[#E2E8F0] p-4">
      <div>
        <p class="text-xs font-semibold text-[#475569] mb-1">Pembuat Inovasi</p>
        <div class="flex flex-wrap gap-1">${renderChips(item.pembuat_inovasi, 10)}</div>
      </div>
      <div>
        <p class="text-xs font-semibold text-[#475569] mb-1">Target Pengguna</p>
        <div class="flex flex-wrap gap-1">${renderChips(item.target_pengguna_inovasi, 10)}</div>
      </div>
    </div>

    <div>
      <h4 class="text-xs font-bold uppercase tracking-wider text-[#475569] mb-2">Deskripsi Inovasi</h4>
      <div class="text-sm text-[#0F172A] leading-relaxed whitespace-pre-line bg-white rounded-xl border border-[#E2E8F0] p-4">${esc(item.deskripsi_inovasi)}</div>
    </div>

    <div>
      <h4 class="text-xs font-bold uppercase tracking-wider text-[#475569] mb-2">Manfaat &amp; Tujuan Inovasi</h4>
      <div class="text-sm text-[#0F172A] leading-relaxed whitespace-pre-line bg-white rounded-xl border border-[#E2E8F0] p-4">${esc(item.manfaat_tujuan_inovasi)}</div>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div class="rounded-xl border border-[#E2E8F0] p-3.5">
        <p class="text-xs font-semibold text-[#475569] mb-2">Link URL Inovasi</p>
        <div class="flex flex-wrap gap-2">${urlHtml}</div>
      </div>
      <div class="rounded-xl border border-[#E2E8F0] p-3.5">
        <p class="text-xs font-semibold text-[#475569] mb-2">Buku Pedoman / Dokumentasi</p>
        <div>${docHtml}</div>
      </div>
    </div>
  `;

  const editable = canEditItem(item);
  document.getElementById("detail-footer").innerHTML = `
    <span class="text-xs text-[#475569] font-mono">Record ID: #${item.id}</span>
    <div class="flex items-center gap-2">
      ${editable ? `
        <button type="button" onclick="closeDetailModal(); openFormModal(${item.id})" class="rounded-lg border border-[#00529B] text-[#00529B] hover:bg-sky-50 px-3.5 py-2 text-xs font-semibold">Edit Data</button>
        <button type="button" onclick="closeDetailModal(); openDeleteModal(${item.id})" class="rounded-lg border border-red-300 text-red-600 hover:bg-red-50 px-3.5 py-2 text-xs font-semibold">Hapus</button>
      ` : ""}
      <button type="button" onclick="closeDetailModal()" class="rounded-lg bg-[#0F172A] text-white px-4 py-2 text-xs font-semibold">Tutup</button>
    </div>
  `;

  document.getElementById("detail-modal").classList.remove("hidden");
}

function closeDetailModal() {
  document.getElementById("detail-modal").classList.add("hidden");
}

function openFormModal(editId = null) {
  if (!canWrite()) {
    showToast("Silakan login sebagai Admin Provinsi atau Admin Kabupaten/Kota.", "error");
    return;
  }
  const form = document.getElementById("innovation-form");
  form.reset();

  const satkerSel = document.getElementById("form-satker");
  const lockNote = document.getElementById("form-satker-lock-note");
  const opSatker = state.currentUser.role === "Admin Kabupaten/Kota" ? state.currentUser.satker : null;

  if (editId !== null) {
    const item = state.innovations.find(x => x.id === editId);
    if (!item) return;
    if (!canEditItem(item)) {
      showToast("Anda hanya dapat mengubah inovasi milik satker Anda.", "error");
      return;
    }
    document.getElementById("form-modal-title").textContent = "Edit Data Inovasi #" + item.id;
    document.getElementById("form-id").value = String(item.id);
    satkerSel.value = item.nama_satker;
    document.getElementById("form-bulan").value = item.waktu_mulai_pemberlakuan;
    const rad = document.querySelector(`input[name="kategori"][value="${item.kategori_inovasi}"]`);
    if (rad) rad.checked = true;
    document.getElementById("form-nama").value = item.nama_inovasi;
    document.getElementById("form-deskripsi").value = item.deskripsi_inovasi;
    document.getElementById("form-manfaat").value = item.manfaat_tujuan_inovasi;
    document.getElementById("form-pembuat").value = item.pembuat_inovasi;
    document.getElementById("form-target").value = item.target_pengguna_inovasi;
    document.getElementById("form-url").value = item.link_url_inovasi || "";
    document.getElementById("form-pedoman").value = item.link_buku_pedoman || "";
  } else {
    document.getElementById("form-modal-title").textContent = "Tambah Inovasi Baru";
    document.getElementById("form-id").value = "";
    if (opSatker) satkerSel.value = opSatker;
  }

  satkerSel.disabled = Boolean(opSatker);
  setVisible(lockNote, Boolean(opSatker));
  document.getElementById("form-modal").classList.remove("hidden");
}

function closeFormModal() {
  document.getElementById("form-modal").classList.add("hidden");
}

async function handleInnovationSubmit(evt) {
  evt.preventDefault();
  const idRaw = document.getElementById("form-id").value;
  const payload = {
    nama_satker: document.getElementById("form-satker").value,
    kategori_inovasi: document.querySelector('input[name="kategori"]:checked').value,
    nama_inovasi: document.getElementById("form-nama").value.trim(),
    deskripsi_inovasi: document.getElementById("form-deskripsi").value.trim(),
    manfaat_tujuan_inovasi: document.getElementById("form-manfaat").value.trim(),
    pembuat_inovasi: document.getElementById("form-pembuat").value.trim(),
    target_pengguna_inovasi: document.getElementById("form-target").value.trim(),
    waktu_mulai_pemberlakuan: document.getElementById("form-bulan").value,
    link_url_inovasi: document.getElementById("form-url").value.trim() || null,
    link_buku_pedoman: document.getElementById("form-pedoman").value.trim() || null
  };

  const btn = document.getElementById("btn-save-innovation");
  btn.disabled = true;
  try {
    if (idRaw) {
      const res = await apiFetch(`/api/innovations/${idRaw}`, {
        method: "PUT",
        body: JSON.stringify(payload)
      });
      const idx = state.innovations.findIndex(x => x.id === Number(idRaw));
      if (idx !== -1) state.innovations[idx] = res.data;
      showToast("Perubahan inovasi #" + idRaw + " tersimpan.", "success");
    } else {
      const res = await apiFetch("/api/innovations", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      state.innovations.push(res.data);
      showToast("Inovasi baru #" + res.data.id + " berhasil disimpan.", "success");
    }
    closeFormModal();
    renderAll();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

function openDeleteModal(id) {
  const item = state.innovations.find(x => x.id === id);
  if (!item || !canEditItem(item)) {
    showToast("Anda tidak memiliki akses menghapus inovasi ini.", "error");
    return;
  }
  state.pendingDeleteId = id;
  document.getElementById("delete-target-name").textContent = item.nama_inovasi;
  document.getElementById("delete-modal").classList.remove("hidden");
}

function closeDeleteModal() {
  state.pendingDeleteId = null;
  document.getElementById("delete-modal").classList.add("hidden");
}

async function confirmDeleteInnovation() {
  if (state.pendingDeleteId === null) return;
  const targetId = state.pendingDeleteId;
  const btn = document.getElementById("btn-confirm-delete");
  btn.disabled = true;
  try {
    await apiFetch(`/api/innovations/${targetId}`, { method: "DELETE" });
    state.innovations = state.innovations.filter(x => x.id !== targetId);
    closeDeleteModal();
    renderAll();
    showToast("Data inovasi berhasil dihapus.", "info");
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

function buildExportQuery() {
  const params = new URLSearchParams();
  if (state.catalogFilter.satker) params.set("satker", state.catalogFilter.satker);
  if (state.catalogFilter.kategori) params.set("kategori", state.catalogFilter.kategori);
  if (state.catalogFilter.bulan) params.set("bulan", state.catalogFilter.bulan);
  if (state.catalogFilter.kelengkapan) params.set("kelengkapan", state.catalogFilter.kelengkapan);
  if (state.catalogFilter.search.trim()) params.set("q", state.catalogFilter.search.trim());
  const q = params.toString();
  return q ? "?" + q : "";
}

function exportFilteredCSV() {
  window.location.href = "/api/innovations/export" + buildExportQuery();
  showToast("Mengunduh file CSV sesuai filter aktif...", "success");
}

function exportFilteredExcel() {
  window.location.href = "/api/innovations/export.xlsx" + buildExportQuery();
  showToast("Mengunduh file Excel (.xlsx) sesuai filter aktif...", "success");
}

function toggleUserSatkerField() {
  const role = document.getElementById("user-form-role").value;
  const wrap = document.getElementById("user-satker-wrap");
  const sel = document.getElementById("user-form-satker");
  const show = role === "Admin Kabupaten/Kota";
  setVisible(wrap, show);
  sel.required = show;
}

function renderUsers() {
  const admin = isAdmin();
  setVisible(document.getElementById("btn-add-user"), admin);
  setVisible(document.getElementById("user-readonly-notice"), !admin);
  setVisible(document.getElementById("users-table-card"), admin);

  const badge = document.getElementById("users-total-badge");
  if (badge) badge.textContent = `${state.users.length} akun`;

  if (!admin) return;

  const tbody = document.getElementById("users-table-body");
  tbody.innerHTML = state.users.map((u, idx) => {
    const isSelf = state.currentUser && state.currentUser.user === u.user;
    const isProv = u.role === "Admin Provinsi";
    const satkerBadge = isProv
      ? `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-xs font-semibold text-[#00529B]">
           <span class="w-1.5 h-1.5 rounded-full bg-[#00529B]"></span>BPS Provinsi Banten (Semua Satker)
         </span>`
      : `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-[#0F172A]">
           <span class="w-1.5 h-1.5 rounded-full bg-[#68B92E]"></span>${esc(u.satker || "Belum diatur")}
         </span>`;
    const initials = u.user.slice(-2).toUpperCase();
    return `
      <tr class="hover:bg-slate-50/80 transition-colors">
        <td class="py-3.5 px-5 text-center text-xs font-mono text-slate-400 tabular-nums">${idx + 1}</td>
        <td class="py-3.5 px-5">
          <div class="flex items-center gap-3">
            <div class="w-8 h-8 rounded-lg ${isProv ? 'bg-[#00529B] text-white' : 'bg-slate-100 text-[#334155]'} flex items-center justify-center text-xs font-bold shrink-0 font-mono">${esc(initials)}</div>
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <span class="font-semibold text-[#0F172A] font-mono text-sm">${esc(u.user)}</span>
                ${isSelf ? '<span class="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-xs font-semibold text-[#15803D]">Anda</span>' : ''}
              </div>
              <p class="text-xs text-[#475569]">${esc(u.role)}</p>
            </div>
          </div>
        </td>
        <td class="py-3.5 px-5">${satkerBadge}</td>
        <td class="py-3.5 px-5 text-right whitespace-nowrap">
          <div class="inline-flex items-center gap-1.5">
            <button type="button" onclick="openUserModal('${esc(u.user)}')"
              class="inline-flex items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white hover:border-[#00529B] hover:text-[#00529B] px-2.5 py-1.5 text-xs font-semibold text-[#475569] transition-colors">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>
              <span>Edit</span>
            </button>
            ${isSelf ? '' : `
              <button type="button" onclick="openDeleteUserModal('${esc(u.user)}')"
                class="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50/60 hover:bg-red-600 hover:border-red-600 hover:text-white px-2.5 py-1.5 text-xs font-semibold text-red-600 transition-colors">
                <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                <span>Hapus</span>
              </button>
            `}
          </div>
        </td>
      </tr>
    `;
  }).join("");
}

function openUserModal(username = null) {
  if (!isAdmin()) return;
  document.getElementById("user-form").reset();
  const passInput = document.getElementById("user-form-pass");
  const passReq = document.getElementById("user-pass-req");
  const passHint = document.getElementById("user-pass-hint");
  const satkerSel = document.getElementById("user-form-satker");

  if (username) {
    const u = state.users.find(x => x.user === username);
    if (!u) return;
    document.getElementById("user-modal-title").textContent = "Edit Pengguna: " + u.user;
    document.getElementById("user-form-original").value = u.user;
    document.getElementById("user-form-name").value = u.user;
    document.getElementById("user-form-role").value = u.role;
    if (u.satker) satkerSel.value = u.satker;
    passInput.required = false;
    passInput.placeholder = "Kosongkan jika tidak mengubah password";
    setVisible(passReq, false);
    setVisible(passHint, true);
  } else {
    document.getElementById("user-modal-title").textContent = "Tambah Pengguna Baru";
    document.getElementById("user-form-original").value = "";
    passInput.required = true;
    passInput.placeholder = "Minimal 4 karakter";
    setVisible(passReq, true);
    setVisible(passHint, false);
  }
  toggleUserSatkerField();
  document.getElementById("user-modal").classList.remove("hidden");
}

function closeUserModal() {
  document.getElementById("user-modal").classList.add("hidden");
}

async function handleUserSubmit(evt) {
  evt.preventDefault();
  const orig = document.getElementById("user-form-original").value;
  const uname = document.getElementById("user-form-name").value.trim();
  const pwd = document.getElementById("user-form-pass").value;
  const role = document.getElementById("user-form-role").value;
  const satker = role === "Admin Kabupaten/Kota" ? document.getElementById("user-form-satker").value : null;
  const btn = document.getElementById("btn-save-user");

  btn.disabled = true;
  try {
    if (orig) {
      const payload = { user: uname, role, satker };
      if (pwd) payload.password = pwd;
      const res = await apiFetch(`/api/users/${encodeURIComponent(orig)}`, {
        method: "PUT",
        body: JSON.stringify(payload)
      });
      const idx = state.users.findIndex(x => x.user === orig);
      if (idx !== -1) state.users[idx] = res.data;
      if (state.currentUser && state.currentUser.user === orig) {
        state.currentUser = { user: res.data.user, role: res.data.role, satker: res.data.satker };
        syncRoleUI();
      }
      showToast("Akun " + res.data.user + " berhasil diperbarui.", "success");
    } else {
      const res = await apiFetch("/api/users", {
        method: "POST",
        body: JSON.stringify({ user: uname, password: pwd, role, satker })
      });
      state.users.push(res.data);
      state.users.sort((a, b) => a.user.localeCompare(b.user));
      showToast("Akun " + res.data.user + " berhasil ditambahkan.", "success");
    }
    closeUserModal();
    renderAll();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

function openDeleteUserModal(username) {
  if (!isAdmin()) return;
  const target = state.users.find(x => x.user === username);
  if (!target) return;
  state.pendingDeleteUser = username;
  document.getElementById("delete-user-target-name").textContent = target.user;
  document.getElementById("delete-user-target-satker").textContent = target.role === "Admin Provinsi"
    ? "BPS Provinsi Banten (Admin Provinsi)"
    : (target.satker || "-");
  setVisible(document.getElementById("delete-user-modal"), true);
}

function closeDeleteUserModal() {
  state.pendingDeleteUser = null;
  setVisible(document.getElementById("delete-user-modal"), false);
}

async function confirmDeleteUserAccount() {
  if (!isAdmin() || !state.pendingDeleteUser) return;
  const username = state.pendingDeleteUser;
  const btn = document.getElementById("btn-confirm-delete-user");
  btn.disabled = true;
  try {
    await apiFetch(`/api/users/${encodeURIComponent(username)}`, { method: "DELETE" });
    state.users = state.users.filter(x => x.user !== username);
    closeDeleteUserModal();
    renderUsers();
    showToast("Akun " + username + " berhasil dihapus.", "info");
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

function openAccountModal() {
  if (!state.currentUser) {
    openLoginScreen();
    return;
  }
  document.getElementById("account-password-form").reset();
  toggleAccountPasswords(false);
  setVisible(document.getElementById("account-pass-error"), false);
  document.getElementById("account-info-user").textContent = state.currentUser.user;
  document.getElementById("account-info-role").textContent = state.currentUser.role;
  document.getElementById("account-info-satker").textContent = state.currentUser.role === "Admin Provinsi"
    ? "Semua Satker (BPS Provinsi Banten + 8 Kab/Kota)"
    : (state.currentUser.satker || "-");
  setVisible(document.getElementById("account-modal"), true);
}

function closeAccountModal() {
  setVisible(document.getElementById("account-modal"), false);
}

function toggleAccountPasswords(show) {
  const t = show ? "text" : "password";
  ["account-current-pass", "account-new-pass", "account-confirm-pass"].forEach(id => {
    document.getElementById(id).type = t;
  });
}

async function handleChangePasswordSubmit(evt) {
  evt.preventDefault();
  const current_password = document.getElementById("account-current-pass").value;
  const new_password = document.getElementById("account-new-pass").value;
  const confirm_password = document.getElementById("account-confirm-pass").value;
  const errEl = document.getElementById("account-pass-error");
  const btn = document.getElementById("btn-change-password");

  setVisible(errEl, false);
  if (new_password !== confirm_password) {
    errEl.textContent = "Konfirmasi password baru tidak cocok.";
    setVisible(errEl, true);
    return;
  }

  btn.disabled = true;
  try {
    await apiFetch("/api/auth/change-password", {
      method: "POST",
      body: JSON.stringify({ current_password, new_password, confirm_password })
    });
    closeAccountModal();
    showToast("Password berhasil diperbarui.", "success");
  } catch (err) {
    errEl.textContent = err.message;
    setVisible(errEl, true);
  } finally {
    btn.disabled = false;
  }
}

function renderAll() {
  renderDashboard();
  renderCatalog();
  renderUsers();
}

async function bootApp() {
  initSelectOptions();
  try {
    const me = await apiFetch("/api/auth/me");
    state.lastStats = me.stats || null;
    state.currentUser = (me.authenticated && me.user) ? me.user : null;
    syncRoleUI();
    await loadAllData();
    navigateTo("dashboard");
  } catch (err) {
    syncRoleUI();
    showToast(err.message, "error");
  }
}

document.addEventListener("DOMContentLoaded", bootApp);
