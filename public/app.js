/* SeatWise Library — frontend */
const S = { me: null, view: 'dashboard', cache: {}, settings: null };

/* ------------------------------------------------------------- helpers */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (v) =>
  String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => '₹' + Number(n || 0).toLocaleString('en-IN');
const fmtDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d)) return '—';
  return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
};
const initials = (name) => String(name || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const STATUS_LABEL = {
  paid: 'Paid', overdue: 'Overdue', due_soon: 'Due soon', partial: 'Partial', upcoming: 'Upcoming',
  free: 'Free', occupied: 'Paid', due: 'Due', pending: 'Pending', verified: 'Verified',
  rejected: 'Rejected', sent: 'Sent', queued: 'Queued', failed: 'Failed', na: '—'
};

async function api(path, opts = {}) {
  const res = await fetch(path, {
    credentials: 'same-origin',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    ...opts
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty */ }
  if (!res.ok || data.ok === false) throw new Error(data.error || 'Server error (' + res.status + ')');
  return data;
}
const post = (p, body) => api(p, { method: 'POST', body: JSON.stringify(body || {}) });
const put = (p, body) => api(p, { method: 'PUT', body: JSON.stringify(body || {}) });

function toast(msg, kind = '') {
  let host = $('#toast');
  if (!host) { host = document.createElement('div'); host.id = 'toast'; document.body.appendChild(host); }
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

function openModal(html, opts = {}) {
  closeModal();
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.id = 'overlay';
  ov.innerHTML = `<div class="modal ${opts.wide ? 'wide' : ''}">${html}</div>`;
  ov.addEventListener('click', (e) => { if (e.target === ov) closeModal(); });
  document.body.appendChild(ov);
  const first = ov.querySelector('input:not([type=hidden]), select, textarea');
  if (first && opts.focus !== false) setTimeout(() => first.focus(), 40);
  return ov;
}
function closeModal() { const o = $('#overlay'); if (o) o.remove(); }

function badge(status) {
  return `<span class="badge b-${esc(status)}">${esc(STATUS_LABEL[status] || status)}</span>`;
}
const val = (id) => { const el = $('#' + id); return el ? el.value.trim() : ''; };

/* ---------------------------------------------------------------- boot */
async function boot() {
  try {
    const me = await api('/api/me');
    S.me = me;
    if (me.role === 'admin') return renderAdmin();
    if (me.role === 'student') return renderStudent(me);
    renderLogin();
  } catch (e) {
    $('#app').innerHTML = `<div class="login-wrap"><div class="login-card"><h3>Server se connect nahi ho paya</h3><p class="login-sub">${esc(e.message)}</p><button class="btn primary block" onclick="location.reload()">Dobara koshish karein</button></div></div>`;
  }
}

/* --------------------------------------------------------------- login */
function renderLogin() {
  $('#app').innerHTML = `
    <div class="login-wrap">
      <div class="login-card">
        <div class="brand">
          <div class="brand-mark">S</div>
          <div>
            <div class="brand-name">SeatWise Library</div>
            <div style="font-size:11.5px;color:#6b7280">Seat, fees aur reminders — ek jagah</div>
          </div>
        </div>
        <p class="login-sub">Login karke apna seat aur fees dekhein, ya admin panel kholein.</p>
        <div class="tabs">
          <button id="tabAdmin" class="on" data-act="login-tab" data-role="admin">Admin</button>
          <button id="tabStudent" data-act="login-tab" data-role="student">Student</button>
        </div>
        <form id="loginForm" data-role="admin">
          <div id="adminFields">
            <div class="field"><label>Username</label><input type="text" id="lgUser" value="admin" autocomplete="username"></div>
            <div class="field"><label>Password</label><input type="password" id="lgPass" placeholder="••••••••" autocomplete="current-password"></div>
          </div>
          <div id="studentFields" class="hide">
            <div class="field"><label>Mobile number</label><input type="tel" id="lgMobile" placeholder="10 digit mobile" autocomplete="username"></div>
            <div class="field"><label>Password</label><input type="password" id="lgSpass" placeholder="Admin ne jo diya" autocomplete="current-password">
              <div class="hint">Pehli baar: apne mobile number ke last 6 digit daalein.</div></div>
          </div>
          <button class="btn primary block" type="submit" id="lgBtn">Login</button>
        </form>
        <div style="margin-top:16px;font-size:11.5px;color:#9aa0b5;text-align:center">v<span id="verNum">—</span></div>
      </div>
    </div>`;
  api('/api/version').then((v) => { const el = $('#verNum'); if (el) el.textContent = v.version + ' · ' + v.build; }).catch(() => {});
}

function switchLoginTab(role) {
  $('#loginForm').dataset.role = role;
  $('#adminFields').classList.toggle('hide', role !== 'admin');
  $('#studentFields').classList.toggle('hide', role !== 'student');
  $('#tabAdmin').classList.toggle('on', role === 'admin');
  $('#tabStudent').classList.toggle('on', role === 'student');
}

async function doLogin(e) {
  e.preventDefault();
  const role = $('#loginForm').dataset.role;
  const body = role === 'admin'
    ? { role, username: val('lgUser'), password: $('#lgPass').value }
    : { role, mobile: val('lgMobile'), password: $('#lgSpass').value };
  const btn = $('#lgBtn');
  btn.disabled = true; btn.textContent = 'Login ho raha hai…';
  try {
    await post('/api/login', body);
    await boot();
  } catch (err) {
    toast(err.message, 'err');
    btn.disabled = false; btn.textContent = 'Login';
  }
}

/* --------------------------------------------------------------- admin */
const NAV = [
  ['dashboard', 'Dashboard', '▦'],
  ['seats', 'Seats', '▤'],
  ['students', 'Students', '☺'],
  ['payments', 'Payments', '₹'],
  ['reminders', 'Reminders', '✉'],
  ['settings', 'Settings', '⚙']
];

function renderAdmin() {
  $('#app').innerHTML = `
    <div class="shell">
      <aside class="sidebar">
        <div class="brand">
          <div class="brand-mark">S</div>
          <div><div class="brand-name" id="libName">Library</div>
          <div style="font-size:11px;color:#6b7280">Admin panel</div></div>
        </div>
        ${NAV.map(([k, l, ic]) => `<button class="nav-item" data-act="nav" data-view="${k}"><span class="ic">${ic}</span>${l}</button>`).join('')}
        <div class="sidebar-foot">
          <div class="who">Admin</div>
          <div style="margin-top:6px"><button class="btn sm ghost" data-act="logout">Logout</button></div>
          <div style="margin-top:10px" id="buildStamp">—</div>
        </div>
      </aside>
      <main class="main"><div id="view"></div></main>
    </div>
    <div id="toast"></div>`;
  api('/api/version').then((v) => {
    const b = $('#buildStamp'); if (b) b.textContent = 'v' + v.version + ' · ' + v.build;
  }).catch(() => {});
  setView(S.view || 'dashboard');
}

function setView(view) {
  S.view = view;
  $$('.nav-item').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
  const host = $('#view');
  host.innerHTML = '<div class="empty">Load ho raha hai…</div>';
  const fn = { dashboard: viewDashboard, seats: viewSeats, students: viewStudents, payments: viewPayments, reminders: viewReminders, settings: viewSettings }[view];
  if (fn) fn().catch((e) => { host.innerHTML = `<div class="card"><div class="empty">${esc(e.message)}</div></div>`; });
}

/* ---------- dashboard ---------- */
async function viewDashboard() {
  const d = await api('/api/admin/overview');
  S.settings = d.settings;
  $('#libName').textContent = d.settings.libraryName || 'Library';
  const s = d.stats;
  const overdueRows = d.overdueList.length
    ? d.overdueList.map((o) => `
      <tr>
        <td><b>${esc(o.name)}</b><div style="font-size:11.5px;color:#6b7280">Seat ${esc(o.seatNo || '—')} · ${esc(o.mobile)}</div></td>
        <td class="num money">${money(o.totalDue)}</td>
        <td>${o.oldest ? `<span class="badge b-overdue">${esc(o.oldest.label)}</span>` : ''}</td>
        <td class="num"><button class="btn sm" data-act="remind-one" data-id="${esc(o.id)}">Remind</button></td>
      </tr>`).join('')
    : '<tr><td colspan="4"><div class="empty">Sab fees clear hain. Koi overdue student nahi.</div></td></tr>';

  const claimRows = d.pendingPayments.length
    ? d.pendingPayments.map((p) => `
      <tr>
        <td><b>${esc(p.studentName)}</b><div style="font-size:11.5px;color:#6b7280">${esc(p.monthLabel)} · UTR ${esc(p.utr || '—')}</div></td>
        <td class="num money">${money(p.amount)}</td>
        <td class="num" style="white-space:nowrap">
          <button class="btn sm ok" data-act="verify-pay" data-id="${esc(p.id)}">Verify</button>
          <button class="btn sm danger" data-act="reject-pay" data-id="${esc(p.id)}">Reject</button>
        </td>
      </tr>`).join('')
    : '<tr><td colspan="3"><div class="empty">Koi payment verify karne ko pending nahi hai.</div></td></tr>';

  $('#view').innerHTML = `
    <div class="topbar">
      <div><h1>Dashboard</h1><div class="sub">${esc(s.month)} · ${esc(d.settings.libraryName)}</div></div>
      <div class="top-actions">
        <button class="btn" data-act="nav" data-view="seats">Seat map</button>
        <button class="btn primary" data-act="add-student">+ New student</button>
      </div>
    </div>
    <div class="stats">
      <div class="stat"><div class="k">Seats</div><div class="v">${s.occupied}/${s.totalSeats}</div><div class="m">${s.vacant} khaali</div></div>
      <div class="stat"><div class="k">Students</div><div class="v">${s.students}</div><div class="m">active</div></div>
      <div class="stat"><div class="k">Collected</div><div class="v">${money(s.collectedThisMonth)}</div><div class="m">${esc(s.month)}</div></div>
      <div class="stat ${s.totalDue ? 'alert' : ''}"><div class="k">Total due</div><div class="v">${money(s.totalDue)}</div><div class="m">${s.overdueStudents} students overdue</div></div>
      <div class="stat"><div class="k">Pending claims</div><div class="v">${s.pendingClaims}</div><div class="m">verify karne ko</div></div>
    </div>
    <div class="split">
      <div class="card">
        <div class="card-head"><h3>Fees pending (overdue)</h3>
          <button class="btn sm" data-act="run-reminders">Send all reminders</button></div>
        <div class="table-wrap"><table><thead><tr><th>Student</th><th class="num">Due</th><th>Since</th><th></th></tr></thead>
        <tbody>${overdueRows}</tbody></table></div>
      </div>
      <div class="card">
        <div class="card-head"><h3>UPI claims to verify</h3><a href="#" data-act="nav" data-view="payments" style="font-size:12.5px">All payments</a></div>
        <div class="table-wrap"><table><thead><tr><th>Student</th><th class="num">Amount</th><th></th></tr></thead>
        <tbody>${claimRows}</tbody></table></div>
      </div>
    </div>`;
}

/* ---------- seats ---------- */
async function viewSeats() {
  const d = await api('/api/seats');
  const seatHtml = d.seats.map((s) => `
    <button class="seat ${s.status}" data-act="seat-click" data-seat="${s.seat}">
      <span class="n">${s.seat}</span>
      <span class="nm">${s.student ? esc(initials(s.student.name)) : 'free'}</span>
    </button>`).join('');
  $('#view').innerHTML = `
    <div class="topbar">
      <div><h1>Seat map</h1><div class="sub">${d.seats.filter((s) => s.student).length} occupied · ${d.seats.filter((s) => !s.student).length} khaali · total ${d.total}</div></div>
      <div class="top-actions"><button class="btn primary" data-act="add-student">+ New student</button></div>
    </div>
    <div class="card card-pad">
      <div class="legend">
        <span><i style="background:#f4fbf6;border:1px solid #bfe6cd"></i>Paid</span>
        <span><i style="background:#fffaf0;border:1px solid #f4d9a8"></i>Fee due</span>
        <span><i style="background:#fff6f6;border:1px solid #f0bcbc"></i>Overdue</span>
        <span><i style="background:#fbfbfe;border:1px dashed #cfd3e3"></i>Khaali</span>
      </div>
      <div class="seat-grid">${seatHtml}</div>
    </div>`;
}

async function seatClick(seatNo) {
  const d = await api('/api/seats');
  const seat = d.seats.find((s) => s.seat === Number(seatNo));
  if (!seat) return;
  if (seat.student) {
    const det = await api('/api/students/' + seat.student.id);
    return studentModal(det);
  }
  openModal(`
    <div class="modal-head"><h3>Seat ${seat.seat} khaali hai</h3><button class="x" data-act="close">×</button></div>
    <div class="modal-body"><p style="color:#6b7280;font-size:13.5px">Is seat par naya student add karein.</p></div>
    <div class="modal-foot"><button class="btn" data-act="close">Cancel</button>
      <button class="btn primary" data-act="add-student" data-seat="${seat.seat}">+ Add student</button></div>`);
}

/* ---------- students ---------- */
async function viewStudents(q = '') {
  const d = await api('/api/students' + (q ? '?q=' + encodeURIComponent(q) : ''));
  const rows = d.students.length
    ? d.students.map((s) => `
      <tr>
        <td><span class="badge b-pending">${esc(s.seatNo || '—')}</span></td>
        <td><b>${esc(s.name)}</b><div style="font-size:11.5px;color:#6b7280">${esc(s.email || '')}</div></td>
        <td class="mono">${esc(s.mobile)}</td>
        <td>${esc(s.parentName || '—')}<div style="font-size:11.5px;color:#6b7280">${esc(s.parentMobile || '')}</div></td>
        <td class="num money">${money(s.monthlyFee)}</td>
        <td>${badge(s.fee.status)}</td>
        <td class="num money">${s.fee.totalDue ? money(s.fee.totalDue) : '—'}</td>
        <td class="num"><button class="btn sm" data-act="student-open" data-id="${esc(s.id)}">Open</button></td>
      </tr>`).join('')
    : '<tr><td colspan="8"><div class="empty">Koi student nahi mila.</div></td></tr>';
  $('#view').innerHTML = `
    <div class="topbar">
      <div><h1>Students</h1><div class="sub">${d.students.length} students</div></div>
      <div class="top-actions">
        <input type="text" id="stdSearch" placeholder="Naam, mobile, seat…" value="${esc(q)}" style="width:230px">
        <button class="btn primary" data-act="add-student">+ New student</button>
      </div>
    </div>
    <div class="card"><div class="table-wrap"><table>
      <thead><tr><th>Seat</th><th>Student</th><th>Mobile</th><th>Parent</th><th class="num">Fee</th><th>Status</th><th class="num">Due</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div></div>`;
  const inp = $('#stdSearch');
  if (inp) {
    let t;
    inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => viewStudents(inp.value.trim()), 350); });
  }
}

function studentForm(st = {}, seatNo = '') {
  return `
    <div class="grid2">
      <div class="field"><label>Student name *</label><input type="text" id="f_name" value="${esc(st.name || '')}" placeholder="Poora naam"></div>
      <div class="field"><label>Seat number</label><input type="number" id="f_seat" min="1" value="${esc(st.seatNo || seatNo || '')}" placeholder="jaise 12"></div>
      <div class="field"><label>Mobile *</label><input type="tel" id="f_mobile" value="${esc(st.mobile || '')}" placeholder="10 digit"></div>
      <div class="field"><label>Email</label><input type="email" id="f_email" value="${esc(st.email || '')}" placeholder="name@email.com"></div>
      <div class="field"><label>Parent name</label><input type="text" id="f_pname" value="${esc(st.parentName || '')}"></div>
      <div class="field"><label>Parent mobile</label><input type="tel" id="f_pmobile" value="${esc(st.parentMobile || '')}"></div>
      <div class="field"><label>Monthly fee (₹)</label><input type="number" id="f_fee" min="0" value="${esc(st.monthlyFee || '')}" placeholder="khaali = default fee"></div>
      <div class="field"><label>Join date</label><input type="date" id="f_join" value="${esc(st.joinDate || new Date().toISOString().slice(0, 10))}"></div>
    </div>
    <div class="field"><label>Address</label><textarea id="f_addr" placeholder="Ghar ka pata">${esc(st.address || '')}</textarea></div>
    <div class="field"><label>Notes</label><input type="text" id="f_notes" value="${esc(st.notes || '')}" placeholder="optional"></div>
    ${st.id ? '' : `<div class="field"><label>Student login password</label><input type="text" id="f_pass" placeholder="khaali chhodein = mobile ke last 6 digit"></div>`}`;
}

function collectStudent() {
  return {
    name: val('f_name'), seatNo: val('f_seat'), mobile: val('f_mobile'), email: val('f_email'),
    parentName: val('f_pname'), parentMobile: val('f_pmobile'), monthlyFee: val('f_fee'),
    joinDate: val('f_join'), address: val('f_addr'), notes: val('f_notes'), password: val('f_pass')
  };
}

function addStudentModal(seatNo = '') {
  openModal(`
    <div class="modal-head"><h3>Naya student</h3><button class="x" data-act="close">×</button></div>
    <div class="modal-body">${studentForm({}, seatNo)}</div>
    <div class="modal-foot"><button class="btn" data-act="close">Cancel</button>
      <button class="btn primary" data-act="save-student">Save student</button></div>`, { wide: true });
}

async function studentModal(det) {
  const st = det.student;
  const fee = det.fee;
  const months = (fee.unpaid || []).slice(0, 6).map((m) => `<span class="badge b-${esc(m.status)}">${esc(m.label)} · ${money(m.balance)}</span>`).join(' ') || '<span class="badge b-paid">Sab clear</span>';
  const pays = (det.payments || []).slice(0, 8).map((p) => `
    <tr><td>${esc(p.monthLabel || '—')}</td><td class="num money">${money(p.amount)}</td>
    <td>${esc(p.mode)}${p.utr ? '<div style="font-size:11px;color:#6b7280">' + esc(p.utr) + '</div>' : ''}</td>
    <td>${badge(p.status)}</td><td class="num">${fmtDate(p.createdAt)}</td></tr>`).join('')
    || '<tr><td colspan="5"><div class="empty">Abhi koi payment record nahi.</div></td></tr>';

  openModal(`
    <div class="modal-head"><h3>${esc(st.name)} <span class="badge b-pending">Seat ${esc(st.seatNo || '—')}</span></h3>
      <button class="x" data-act="close">×</button></div>
    <div class="modal-body">
      <div class="stats" style="grid-template-columns:repeat(3,1fr);margin-bottom:14px">
        <div class="stat"><div class="k">Monthly fee</div><div class="v" style="font-size:19px">${money(st.monthlyFee)}</div></div>
        <div class="stat ${fee.totalDue ? 'alert' : ''}"><div class="k">Total due</div><div class="v" style="font-size:19px">${money(fee.totalDue)}</div></div>
        <div class="stat"><div class="k">Status</div><div class="v" style="font-size:19px">${esc(STATUS_LABEL[fee.status] || fee.status)}</div></div>
      </div>
      <div style="margin-bottom:14px"><div style="font-size:12px;color:#6b7280;margin-bottom:6px">Unpaid months</div><div class="pill-row">${months}</div></div>
      <dl class="kv" style="margin-bottom:16px">
        <dt>Mobile</dt><dd>${esc(st.mobile)}</dd>
        <dt>Email</dt><dd>${esc(st.email || '—')}</dd>
        <dt>Parent</dt><dd>${esc(st.parentName || '—')} ${st.parentMobile ? '· ' + esc(st.parentMobile) : ''}</dd>
        <dt>Address</dt><dd>${esc(st.address || '—')}</dd>
        <dt>Join date</dt><dd>${fmtDate(st.joinDate)}</dd>
        <dt>Notes</dt><dd>${esc(st.notes || '—')}</dd>
      </dl>
      <h4 style="font-size:13px;margin-bottom:8px">Payments</h4>
      <div class="table-wrap" style="border:1px solid #e6e8f0;border-radius:10px;margin-bottom:4px">
        <table><thead><tr><th>Month</th><th class="num">Amount</th><th>Mode</th><th>Status</th><th class="num">Date</th></tr></thead><tbody>${pays}</tbody></table>
      </div>
    </div>
    <div class="modal-foot">
      <button class="btn danger" data-act="archive-student" data-id="${esc(st.id)}">Archive</button>
      <button class="btn" data-act="edit-student" data-id="${esc(st.id)}">Edit</button>
      <button class="btn" data-act="student-qr" data-id="${esc(st.id)}" data-amount="${fee.totalDue || st.monthlyFee}">UPI QR</button>
      <button class="btn" data-act="remind-one" data-id="${esc(st.id)}">Send reminder</button>
      <button class="btn primary" data-act="pay-modal" data-id="${esc(st.id)}" data-amount="${fee.totalDue || st.monthlyFee}">Record payment</button>
    </div>`, { wide: true });
}

async function editStudentModal(id) {
  const det = await api('/api/students/' + id);
  openModal(`
    <div class="modal-head"><h3>Edit — ${esc(det.student.name)}</h3><button class="x" data-act="close">×</button></div>
    <div class="modal-body">${studentForm(det.student)}</div>
    <div class="modal-foot"><button class="btn" data-act="close">Cancel</button>
      <button class="btn primary" data-act="update-student" data-id="${esc(id)}">Save changes</button></div>`, { wide: true });
}

function payModal(id, amount) {
  const m = new Date();
  const cur = m.getFullYear() + '-' + String(m.getMonth() + 1).padStart(2, '0');
  openModal(`
    <div class="modal-head"><h3>Payment record karein</h3><button class="x" data-act="close">×</button></div>
    <div class="modal-body">
      <div class="grid2">
        <div class="field"><label>Amount (₹) *</label><input type="number" id="p_amt" min="1" value="${esc(amount || '')}"></div>
        <div class="field"><label>Month</label><input type="month" id="p_month" value="${cur}"></div>
        <div class="field"><label>Mode</label><select id="p_mode">
          <option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option><option value="bank">Bank transfer</option>
        </select></div>
        <div class="field"><label>UTR / reference</label><input type="text" id="p_utr" placeholder="optional"></div>
      </div>
      <div class="field"><label>Note</label><input type="text" id="p_note" placeholder="optional"></div>
    </div>
    <div class="modal-foot"><button class="btn" data-act="close">Cancel</button>
      <button class="btn primary" data-act="save-payment" data-id="${esc(id)}">Save as paid</button></div>`);
}

async function studentQrModal(id, amount) {
  const det = await api('/api/students/' + id);
  try {
    const q = await api('/api/upi/qr?amount=' + encodeURIComponent(amount || 0) + '&note=' + encodeURIComponent('Fee ' + det.student.name + ' seat ' + (det.student.seatNo || '')));
    openModal(`
      <div class="modal-head"><h3>UPI QR — ${esc(det.student.name)}</h3><button class="x" data-act="close">×</button></div>
      <div class="modal-body qr-box">
        <img src="${q.qr}" alt="UPI QR">
        <div style="font-size:22px;font-weight:700;margin-top:10px">${money(q.amount)}</div>
        <div class="upi-id">${esc(q.upiId)}</div>
        <div class="msg-body" style="margin-top:12px;text-align:left">Student is QR ko kisi bhi UPI app (GPay / PhonePe / Paytm) se scan karke pay kar sakta hai. Payment aane par "Record payment" se entry karein.</div>
      </div>
      <div class="modal-foot"><a class="btn" href="${esc(q.link)}">UPI app me kholo</a>
        <button class="btn primary" data-act="close">Done</button></div>`);
  } catch (e) { toast(e.message, 'err'); }
}

/* ---------- payments ---------- */
async function viewPayments(filter = '') {
  const d = await api('/api/payments' + (filter ? '?status=' + filter : ''));
  const rows = d.payments.length
    ? d.payments.map((p) => `
      <tr>
        <td><b>${esc(p.studentName)}</b><div style="font-size:11.5px;color:#6b7280">Seat ${esc(p.seatNo || '—')}</div></td>
        <td>${esc(p.monthLabel || '—')}</td>
        <td class="num money">${money(p.amount)}</td>
        <td>${esc(p.mode)}<div style="font-size:11px;color:#6b7280">${esc(p.utr || '')}</div></td>
        <td>${badge(p.status)}</td>
        <td class="num">${fmtDate(p.createdAt)}</td>
        <td class="num" style="white-space:nowrap">
          ${p.status === 'pending' ? `<button class="btn sm ok" data-act="verify-pay" data-id="${esc(p.id)}">Verify</button>
          <button class="btn sm danger" data-act="reject-pay" data-id="${esc(p.id)}">Reject</button>` : '<span style="color:#9aa0b5">—</span>'}
        </td>
      </tr>`).join('')
    : '<tr><td colspan="7"><div class="empty">Koi payment nahi mila.</div></td></tr>';
  const chips = [['', 'Sab'], ['pending', 'Pending'], ['verified', 'Verified'], ['rejected', 'Rejected']]
    .map(([k, l]) => `<button class="chip ${filter === k ? 'on' : ''}" data-act="pay-filter" data-f="${k}">${l}</button>`).join('');
  $('#view').innerHTML = `
    <div class="topbar">
      <div><h1>Payments</h1><div class="sub">UPI claims verify karein ya cash entry karein</div></div>
      <div class="top-actions"><button class="btn primary" data-act="nav" data-view="students">Student chunein</button></div>
    </div>
    <div class="pill-row" style="margin-bottom:14px">${chips}</div>
    <div class="card"><div class="table-wrap"><table>
      <thead><tr><th>Student</th><th>Month</th><th class="num">Amount</th><th>Mode</th><th>Status</th><th class="num">Date</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div></div>`;
}

/* ---------- reminders ---------- */
async function viewReminders() {
  const [st, out] = await Promise.all([api('/api/settings'), api('/api/outbox')]);
  const s = st.settings;
  const prov = s.providers;
  const rows = out.messages.length
    ? out.messages.slice(0, 60).map((m) => `
      <tr>
        <td>${esc(m.channel === 'whatsapp' ? 'WhatsApp' : 'SMS')}</td>
        <td class="mono">${esc(m.to)}</td>
        <td>${esc(m.kind)}</td>
        <td>${badge(m.status)}<div style="font-size:11px;color:#6b7280;max-width:260px">${esc((m.detail || '').slice(0, 90))}</div></td>
        <td class="num">${fmtDate(m.createdAt)}</td>
        <td class="num" style="white-space:nowrap">
          <button class="btn sm" data-act="copy-msg" data-id="${esc(m.id)}">Copy</button>
          ${m.channel === 'whatsapp' ? `<a class="btn sm" target="_blank" rel="noopener" href="${esc(m.waLink || '#')}">Open</a>` : ''}
        </td>
      </tr>`).join('')
    : '<tr><td colspan="6"><div class="empty">Abhi koi message nahi bheja gaya.</div></td></tr>';

  $('#view').innerHTML = `
    <div class="topbar">
      <div><h1>Reminders</h1><div class="sub">Fee due aur overdue students ko WhatsApp + SMS</div></div>
      <div class="top-actions"><button class="btn primary" data-act="run-reminders">Abhi bhejein</button></div>
    </div>
    <div class="stats" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">
      <div class="stat"><div class="k">WhatsApp API</div><div class="v" style="font-size:16px">${prov.whatsapp ? 'Connected' : 'Set nahi hai'}</div>
        <div class="m">${prov.whatsapp ? 'Cloud API se auto send' : '.env me WHATSAPP_TOKEN + WHATSAPP_PHONE_ID'}</div></div>
      <div class="stat"><div class="k">SMS</div><div class="v" style="font-size:16px">${prov.sms ? esc(prov.smsProvider || 'Connected') : 'Set nahi hai'}</div>
        <div class="m">${prov.sms ? 'auto send on' : '.env me SMS_PROVIDER + keys'}</div></div>
      <div class="stat"><div class="k">Auto reminders</div><div class="v" style="font-size:16px">${s.autoReminders ? 'On' : 'Off'}</div>
        <div class="m">${s.reminderDaysBefore} din pehle reminder</div></div>
    </div>
    <div class="card" style="margin-bottom:16px">
      <div class="card-head"><h3>Message log</h3><button class="btn sm" data-act="nav" data-view="settings">Templates edit</button></div>
      <div class="table-wrap"><table><thead><tr><th>Channel</th><th>To</th><th>Type</th><th>Status</th><th class="num">Date</th><th></th></tr></thead>
      <tbody>${rows}</tbody></table></div>
    </div>`;
  S.cache.outbox = out.messages;
}

/* ---------- settings ---------- */
async function viewSettings() {
  const d = await api('/api/settings');
  const s = d.settings;
  $('#libName').textContent = s.libraryName || 'Library';
  $('#view').innerHTML = `
    <div class="topbar"><div><h1>Settings</h1><div class="sub">Library, fees, UPI aur message templates</div></div></div>
    <div class="split">
      <div class="card">
        <div class="card-head"><h3>Library & fees</h3></div>
        <div class="card-body">
          <div class="field"><label>Library ka naam</label><input type="text" id="s_name" value="${esc(s.libraryName)}"></div>
          <div class="grid2">
            <div class="field"><label>Total seats</label><input type="number" id="s_seats" min="1" value="${esc(s.totalSeats)}"></div>
            <div class="field"><label>Default monthly fee (₹)</label><input type="number" id="s_fee" min="0" value="${esc(s.monthlyFee)}"></div>
            <div class="field"><label>Fee due day (har mahine)</label><input type="number" id="s_dueday" min="1" max="28" value="${esc(s.dueDay)}"></div>
            <div class="field"><label>Reminder kitne din pehle</label><input type="number" id="s_before" min="0" max="30" value="${esc(s.reminderDaysBefore)}"></div>
          </div>
          <div class="field"><label>Owner name</label><input type="text" id="s_owner" value="${esc(s.ownerName || '')}"></div>
          <div class="field"><label>Owner mobile</label><input type="tel" id="s_ownerMobile" value="${esc(s.ownerMobile || '')}"></div>
          <div class="field"><label>Address</label><textarea id="s_addr">${esc(s.address || '')}</textarea></div>
        </div>
      </div>
      <div class="card">
        <div class="card-head"><h3>UPI payment</h3></div>
        <div class="card-body">
          <div class="field"><label>UPI ID (VPA)</label><input type="text" id="s_upi" value="${esc(s.upiId)}" placeholder="jaise 9876543210@ybl">
            <div class="hint">Isi par students ka payment aayega. QR isi se banta hai.</div></div>
          <div class="field"><label>Payee name (UPI me dikhega)</label><input type="text" id="s_upiname" value="${esc(s.upiName || '')}" placeholder="jaise Sharma Library"></div>
          <div class="field"><label><input type="checkbox" id="s_auto" ${s.autoReminders ? 'checked' : ''}> Auto reminders chalu</label></div>
          <div class="field"><label><input type="checkbox" id="s_wa" ${s.whatsappEnabled ? 'checked' : ''}> WhatsApp par bhejein</label></div>
          <div class="field"><label><input type="checkbox" id="s_sms" ${s.smsEnabled ? 'checked' : ''}> SMS par bhejein</label></div>
          <div class="field"><label>Template — due soon</label><textarea id="s_t1" rows="4">${esc(s.tplDueSoon)}</textarea>
            <div class="hint">{name} {library} {amount} {month} {dueDate} {seat} {upi}</div></div>
          <div class="field"><label>Template — overdue</label><textarea id="s_t2" rows="4">${esc(s.tplOverdue)}</textarea></div>
        </div>
      </div>
    </div>
    <div style="margin-top:16px;display:flex;gap:8px;justify-content:flex-end">
      <button class="btn" data-act="preview-tpl">Preview message</button>
      <button class="btn primary" data-act="save-settings">Save settings</button>
    </div>`;
}

async function saveSettings() {
  try {
    await put('/api/settings', {
      libraryName: val('s_name'), totalSeats: val('s_seats'), monthlyFee: val('s_fee'),
      dueDay: val('s_dueday'), reminderDaysBefore: val('s_before'), ownerName: val('s_owner'),
      ownerMobile: val('s_ownerMobile'), address: val('s_addr'), upiId: val('s_upi'), upiName: val('s_upiname'),
      autoReminders: $('#s_auto').checked, whatsappEnabled: $('#s_wa').checked, smsEnabled: $('#s_sms').checked,
      tplDueSoon: val('s_t1'), tplOverdue: val('s_t2')
    });
    toast('Settings save ho gayi', 'ok');
    viewSettings();
  } catch (e) { toast(e.message, 'err'); }
}

/* -------------------------------------------------------- student portal */
function renderStudent(me) {
  const st = me.student;
  const f = st.fee;
  const unpaid = f.unpaid.length
    ? f.unpaid.map((m) => `<tr><td>${esc(m.label)}</td><td class="num money">${money(m.fee)}</td>
        <td class="num money">${m.paid ? money(m.paid) : '—'}</td><td>${badge(m.status)}</td><td class="num">${esc(m.dueDateLabel)}</td></tr>`).join('')
    : '<tr><td colspan="5"><div class="empty">Sab fees paid hain. Shukriya!</div></td></tr>';
  const hist = (me.payments || []).map((p) => `
    <tr><td>${esc(p.monthLabel || '—')}</td><td class="num money">${money(p.amount)}</td>
    <td>${esc(p.mode)}</td><td>${badge(p.status)}</td><td class="num">${fmtDate(p.createdAt)}</td></tr>`).join('')
    || '<tr><td colspan="5"><div class="empty">Abhi koi payment record nahi.</div></td></tr>';
  const pendingClaim = (me.payments || []).find((p) => p.status === 'pending');
  $('#app').innerHTML = `
    <div class="shell">
      <aside class="sidebar">
        <div class="brand"><div class="brand-mark">S</div>
          <div><div class="brand-name">${esc((me.settings && me.settings.libraryName) || 'My Library')}</div>
          <div style="font-size:11px;color:#6b7280">Student portal</div></div></div>
        <button class="nav-item on"><span class="ic">▦</span>My account</button>
        <div class="sidebar-foot"><div class="who">${esc(st.name)}</div>
          <div style="margin-top:6px"><button class="btn sm ghost" data-act="logout">Logout</button></div></div>
      </aside>
      <main class="main">
        <div class="sp-hero">
          <div class="nm">${esc(st.name)}</div>
          <div class="mt">Seat ${esc(st.seatNo || '—')} · ${esc(st.mobile)}</div>
          <div class="amt">${money(f.totalDue)}<small>${f.totalDue ? 'Total pending fees' : 'Koi fees pending nahi'}</small></div>
        </div>
        <div class="split">
          <div>
            <div class="card" style="margin-bottom:16px">
              <div class="card-head"><h3>Fees detail</h3>${badge(f.status)}</div>
              <div class="table-wrap"><table><thead><tr><th>Month</th><th class="num">Fee</th><th class="num">Paid</th><th>Status</th><th class="num">Due date</th></tr></thead>
              <tbody>${unpaid}</tbody></table></div>
            </div>
            <div class="card">
              <div class="card-head"><h3>Meri details</h3></div>
              <div class="card-body"><dl class="kv">
                <dt>Mobile</dt><dd>${esc(st.mobile)}</dd>
                <dt>Email</dt><dd>${esc(st.email || '—')}</dd>
                <dt>Address</dt><dd>${esc(st.address || '—')}</dd>
                <dt>Parent</dt><dd>${esc(st.parentName || '—')} ${st.parentMobile ? '· ' + esc(st.parentMobile) : ''}</dd>
                <dt>Monthly fee</dt><dd class="money">${money(st.monthlyFee)}</dd>
                <dt>Join date</dt><dd>${fmtDate(st.joinDate)}</dd>
              </dl></div>
            </div>
            <div class="card">
              <div class="card-head"><h3>Payment history</h3>${pendingClaim ? '<span class="badge b-pending">1 claim verify hone ko</span>' : ''}</div>
              <div class="table-wrap"><table><thead><tr><th>Month</th><th class="num">Amount</th><th>Mode</th><th>Status</th><th class="num">Date</th></tr></thead>
              <tbody>${hist}</tbody></table></div>
            </div>
          </div>
          <div class="card">
            <div class="card-head"><h3>Fee pay karein — UPI</h3></div>
            <div class="card-body">
              <div class="field"><label>Amount (₹)</label><input type="number" id="sp_amt" min="1" value="${f.totalDue || st.monthlyFee}"></div>
              <div class="qr-box" id="qrHost"><div class="empty">QR load ho raha hai…</div></div>
              <div style="margin-top:14px">
                <div class="field"><label>Payment ke baad UTR / reference number</label>
                  <input type="text" id="sp_utr" placeholder="UPI app me 'Transaction ID' dikhta hai">
                  <div class="hint">Payment karne ke baad yahan UTR daal kar submit karein — admin verify karega, phir app me paid dikhega.</div></div>
                <button class="btn primary block" data-act="claim-payment">Payment submit karein</button>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div><div id="toast"></div>`;
  loadStudentQr();
  const amt = $('#sp_amt');
  if (amt) amt.addEventListener('change', loadStudentQr);
}

async function loadStudentQr() {
  const host = $('#qrHost');
  if (!host) return;
  const amount = Number(val('sp_amt') || 0);
  try {
    const q = await api('/api/my/qr?amount=' + encodeURIComponent(amount));
    host.innerHTML = `<img src="${q.qr}" alt="UPI QR">
      <div style="font-size:20px;font-weight:700;margin-top:8px">${money(q.amount)}</div>
      <div class="upi-id">${esc(q.upiId)}</div>
      <a class="btn" style="margin-top:10px" href="${esc(q.link)}">UPI app me kholo</a>`;
  } catch (e) {
    host.innerHTML = `<div class="empty">${esc(e.message)}</div>`;
  }
}

async function claimPayment() {
  try {
    const d = await post('/api/my/claim', { amount: Number(val('sp_amt')), utr: val('sp_utr') });
    toast(d.message || 'Payment submit ho gaya', 'ok');
    await boot();
  } catch (e) { toast(e.message, 'err'); }
}

/* ------------------------------------------------------------- actions */
document.addEventListener('submit', (e) => {
  if (e.target.id === 'loginForm') doLogin(e);
});

document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  const id = el.dataset.id;
  try {
    switch (act) {
      case 'login-tab': ev.preventDefault(); switchLoginTab(el.dataset.role); break;
      case 'logout': await post('/api/logout'); location.reload(); break;
      case 'nav': ev.preventDefault(); setView(el.dataset.view); break;
      case 'close': closeModal(); break;

      case 'seat-click': await seatClick(el.dataset.seat); break;
      case 'add-student': addStudentModal(el.dataset.seat || ''); break;
      case 'save-student': {
        const d = await post('/api/students', collectStudent());
        closeModal();
        toast(`Student add ho gaya. Login password: ${d.tempPassword}`, 'ok');
        setView(S.view === 'dashboard' ? 'students' : S.view);
        break;
      }
      case 'student-open': {
        const det = await api('/api/students/' + id);
        await studentModal(det);
        break;
      }
      case 'edit-student': await editStudentModal(id); break;
      case 'update-student': {
        await put('/api/students/' + id, collectStudent());
        closeModal(); toast('Update ho gaya', 'ok'); setView(S.view);
        break;
      }
      case 'archive-student': {
        if (!confirm('Is student ko archive karein? Seat khaali ho jayegi, records rahenge.')) break;
        await api('/api/students/' + id, { method: 'DELETE' });
        closeModal(); toast('Student archive ho gaya', 'ok'); setView(S.view);
        break;
      }
      case 'pay-modal': payModal(id, el.dataset.amount); break;
      case 'save-payment': {
        await post('/api/payments', {
          studentId: id, amount: Number(val('p_amt')), month: val('p_month'),
          mode: val('p_mode'), utr: val('p_utr'), note: val('p_note')
        });
        closeModal(); toast('Payment save ho gaya', 'ok'); setView(S.view);
        break;
      }
      case 'verify-pay': await post('/api/payments/' + id + '/verify'); toast('Payment verified', 'ok'); setView(S.view); break;
      case 'reject-pay': await post('/api/payments/' + id + '/reject', { reason: 'Admin ne reject kiya' }); toast('Payment reject kiya', ''); setView(S.view); break;
      case 'student-qr': await studentQrModal(id, el.dataset.amount); break;
      case 'remind-one': {
        el.disabled = true; el.textContent = 'Bhej rahe…';
        const d = await post('/api/reminders/student/' + id);
        const okCount = (d.messages || []).filter((m) => m.status === 'sent').length;
        const queued = (d.messages || []).filter((m) => m.status === 'queued').length;
        toast(okCount ? `${okCount} message bhej diya` : queued ? 'Message queue me hai — Reminders page se copy/WhatsApp karein' : 'Message bheja', okCount ? 'ok' : '');
        el.disabled = false; el.textContent = 'Remind';
        break;
      }
      case 'run-reminders': {
        el.disabled = true; const t = el.textContent; el.textContent = 'Bhej rahe…';
        const d = await post('/api/reminders/run', { force: false });
        toast(d.ran ? `${d.ran} students ko reminder bheja` : 'Koi naya reminder zaroori nahi tha', 'ok');
        el.disabled = false; el.textContent = t;
        if (S.view === 'reminders') viewReminders();
        break;
      }
      case 'pay-filter': viewPayments(el.dataset.f); break;
      case 'copy-msg': {
        const m = (S.cache.outbox || []).find((x) => x.id === id);
        if (m) { await navigator.clipboard.writeText(m.body); toast('Message copy ho gaya', 'ok'); }
        break;
      }
      case 'save-settings': await saveSettings(); break;
      case 'preview-tpl': {
        const d = await post('/api/reminders/preview', { kind: 'overdue' });
        openModal(`<div class="modal-head"><h3>Message preview</h3><button class="x" data-act="close">×</button></div>
          <div class="modal-body"><div class="msg-body">${esc(d.body)}</div></div>
          <div class="modal-foot"><button class="btn primary" data-act="close">Band karein</button></div>`);
        break;
      }
      case 'claim-payment': await claimPayment(); break;
    }
  } catch (e) {
    toast(e.message, 'err');
  }
});

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

boot();
