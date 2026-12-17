'use strict';
/**
 * SeatWise Library — seat + fee manager with UPI payments and WhatsApp/SMS reminders.
 * Zero external services needed to run: data is a JSON file, payments are UPI QR based.
 */
const express = require('express');
const QRCode = require('qrcode');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const APP_VERSION = '1.0.0';
const BUILD_STAMP = '2026-12-17 10:45 IST';
const PORT = Number(process.env.PORT || 4000);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
fs.mkdirSync(DATA_DIR, { recursive: true });

/* ------------------------------------------------------------------ store */
const DEFAULT_SETTINGS = {
  libraryName: 'My Study Library',
  ownerName: '',
  ownerMobile: '',
  address: '',
  totalSeats: 100,
  monthlyFee: 600,
  dueDay: 5,
  reminderDaysBefore: 3,
  graceDays: 0,
  upiId: '',
  upiName: '',
  autoReminders: true,
  whatsappEnabled: true,
  smsEnabled: true,
  tplDueSoon:
    'Hello {name}, aapki {library} ki fees ({amount}) {month} ke liye {dueDate} ko due hai. Seat {seat}. UPI se turant pay karein: {upi}\n- {library}',
  tplOverdue:
    'Hello {name}, {library} me {month} ki fees ({amount}) pending hai (due date {dueDate} thi). Seat {seat}. Kripya jaldi pay karein: {upi}\n- {library}'
};

function freshDb() {
  return {
    settings: { ...DEFAULT_SETTINGS },
    students: [],
    payments: [],
    outbox: [],
    reminders: [],
    seq: { student: 0, payment: 0, msg: 0 }
  };
}

function migrate(raw) {
  const base = freshDb();
  const d = raw && typeof raw === 'object' ? raw : {};
  const out = {
    settings: { ...base.settings, ...(d.settings || {}) },
    students: Array.isArray(d.students) ? d.students : [],
    payments: Array.isArray(d.payments) ? d.payments : [],
    outbox: Array.isArray(d.outbox) ? d.outbox : [],
    reminders: Array.isArray(d.reminders) ? d.reminders : [],
    seq: { ...base.seq, ...(d.seq || {}) }
  };
  return out;
}

function loadDb() {
  if (fs.existsSync(DB_FILE)) {
    try {
      return migrate(JSON.parse(fs.readFileSync(DB_FILE, 'utf8')));
    } catch (e) {
      const backup = DB_FILE + '.corrupt-' + Date.now();
      fs.copyFileSync(DB_FILE, backup);
      console.error('[db] could not parse db.json, backed up to', backup, e.message);
    }
  }
  const fresh = freshDb();
  fs.writeFileSync(DB_FILE, JSON.stringify(fresh, null, 2));
  return fresh;
}

let db = loadDb();

function save() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}
function nextId(kind) {
  db.seq[kind] = (db.seq[kind] || 0) + 1;
  return kind[0] + db.seq[kind];
}

/* ------------------------------------------------------------------- auth */
const SECRET = (() => {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  const f = path.join(DATA_DIR, 'secret.key');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  const s = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(f, s, { mode: 0o600 });
  return s;
})();

const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASS || 'admin123';

function sign(obj) {
  const body = Buffer.from(JSON.stringify(obj)).toString('base64url');
  const mac = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return body + '.' + mac;
}
function unsign(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const want = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  const a = Buffer.from(want);
  const b = Buffer.from(mac || '');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const obj = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (obj.exp && Date.now() > obj.exp) return null;
    return obj;
  } catch {
    return null;
  }
}
function hashPw(pw, salt) {
  return crypto.createHash('sha256').update(String(salt) + '::' + String(pw)).digest('hex');
}
function safeEq(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  if (x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}
function sessionOf(req) {
  return unsign(parseCookies(req).sess);
}

/* -------------------------------------------------------------- fee logic */
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function monthKey(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
}
function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return MONTH_NAMES[m - 1] + ' ' + y;
}
function monthList(fromKey, toKey) {
  const [fy, fm] = fromKey.split('-').map(Number);
  const [ty, tm] = toKey.split('-').map(Number);
  const out = [];
  let y = fy;
  let m = fm;
  while (y < ty || (y === ty && m <= tm)) {
    out.push(y + '-' + String(m).padStart(2, '0'));
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
    if (out.length > 240) break;
  }
  return out;
}
function dueDateOf(key) {
  const [y, m] = key.split('-').map(Number);
  const day = Math.min(Math.max(Number(db.settings.dueDay) || 5, 1), 28);
  return new Date(y, m - 1, day, 0, 0, 0, 0);
}
function fmtDate(d) {
  const dt = new Date(d);
  return String(dt.getDate()).padStart(2, '0') + '/' + String(dt.getMonth() + 1).padStart(2, '0') + '/' + dt.getFullYear();
}
function feeOf(st) {
  const own = Number(st.monthlyFee);
  if (own > 0) return own;
  return Number(db.settings.monthlyFee) || 0;
}

/** 'YYYY-MM-DD' ko local date ki tarah padhta hai (UTC shift se mahina na badle). */
function parseDateOnly(v, fallback) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ''));
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = v ? new Date(v) : null;
  return d && !isNaN(d) ? d : fallback;
}

/** Full fee picture for one student. */
function feeInfo(st, today = new Date()) {
  const fee = feeOf(st);
  const join = parseDateOnly(st.joinDate, new Date(st.createdAt || Date.now()));
  const startKey = monthKey(join);
  const curKey = monthKey(today);
  const months = monthList(startKey, curKey);
  const paidByMonth = {};
  for (const p of db.payments) {
    if (p.studentId !== st.id || p.status !== 'verified' || !p.month) continue;
    paidByMonth[p.month] = (paidByMonth[p.month] || 0) + Number(p.amount || 0);
  }
  const rows = months.map((m) => {
    const paid = paidByMonth[m] || 0;
    const due = dueDateOf(m);
    const isPaid = fee > 0 && paid >= fee;
    let status = 'paid';
    if (!isPaid) {
      if (paid > 0) status = 'partial';
      const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
      if (t > due) status = 'overdue';
      else if (t >= new Date(due.getTime() - (Number(db.settings.reminderDaysBefore) || 0) * 86400000)) status = 'due_soon';
      else status = 'upcoming';
    }
    return {
      month: m,
      label: monthLabel(m),
      fee,
      paid,
      balance: Math.max(fee - paid, 0),
      dueDate: due.toISOString().slice(0, 10),
      dueDateLabel: fmtDate(due),
      status
    };
  });
  const unpaid = rows.filter((r) => r.status !== 'paid');
  const totalDue = unpaid.reduce((s, r) => s + r.balance, 0);
  const current = rows[rows.length - 1] || null;
  const overdue = unpaid.filter((r) => r.status === 'overdue');
  // overall status: koi bhi purana month overdue ho to poora account overdue hai
  let overall = 'paid';
  if (overdue.length) overall = 'overdue';
  else if (unpaid.some((r) => r.status === 'due_soon')) overall = 'due_soon';
  else if (unpaid.length) overall = unpaid[0].status;
  return {
    fee,
    months: rows,
    unpaid,
    totalDue,
    overdueMonths: overdue.length,
    oldestDue: unpaid.length ? unpaid[0] : null,
    current,
    status: !current ? 'na' : overall,
    paidTotal: rows.reduce((s, r) => s + Math.min(r.paid, fee), 0)
  };
}

/* --------------------------------------------------------------- messaging */
function upiLink(amount, note) {
  const s = db.settings;
  if (!s.upiId) return '';
  const pa = encodeURIComponent(s.upiId);
  const pn = encodeURIComponent(s.upiName || s.libraryName || 'Library');
  const am = amount ? Number(amount).toFixed(2) : '';
  const tn = encodeURIComponent((note || 'Library fee').slice(0, 50));
  return `upi://pay?pa=${pa}&pn=${pn}${am ? '&am=' + am : ''}&cu=INR&tn=${tn}`;
}
function fillTpl(tpl, vars) {
  return String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k])));
}

function waTextLink(mobile, body) {
  const digits = String(mobile || '').replace(/\D/g, '');
  const intl = digits.length === 10 ? '91' + digits : digits;
  return `https://wa.me/${intl}?text=${encodeURIComponent(body)}`;
}

async function deliverWhatsApp(to, body) {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_ID;
  if (!token || !phoneId) {
    return { ok: false, provider: 'whatsapp', notConfigured: true, detail: 'WhatsApp API key set nahi hai (WHATSAPP_TOKEN / WHATSAPP_PHONE_ID). Message outbox me save hai — copy karke bhej sakte hain.' };
  }
  const digits = String(to).replace(/\D/g, '');
  const intl = digits.length === 10 ? '91' + digits : digits;
  const tplName = process.env.WHATSAPP_TEMPLATE_NAME;
  const payload = tplName
    ? {
        messaging_product: 'whatsapp',
        to: intl,
        type: 'template',
        template: {
          name: tplName,
          language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'en' },
          components: [{ type: 'body', parameters: [{ type: 'text', text: body.slice(0, 1000) }] }]
        }
      }
    : { messaging_product: 'whatsapp', to: intl, type: 'text', text: { preview_url: true, body: body.slice(0, 4000) } };
  const r = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const txt = await r.text();
  return { ok: r.ok, provider: 'whatsapp', detail: r.ok ? 'sent' : `HTTP ${r.status}: ${txt.slice(0, 400)}` };
}

async function deliverSms(to, body) {
  const provider = (process.env.SMS_PROVIDER || '').toLowerCase();
  const digits = String(to).replace(/\D/g, '');
  const intl = digits.length === 10 ? '91' + digits : digits;
  try {
    if (provider === 'twilio' && process.env.TWILIO_SID && process.env.TWILIO_TOKEN && process.env.TWILIO_FROM) {
      const auth = Buffer.from(process.env.TWILIO_SID + ':' + process.env.TWILIO_TOKEN).toString('base64');
      const form = new URLSearchParams({ To: '+' + intl, From: process.env.TWILIO_FROM, Body: body.slice(0, 900) });
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${process.env.TWILIO_SID}/Messages.json`, {
        method: 'POST',
        headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form.toString()
      });
      const txt = await r.text();
      return { ok: r.ok, provider: 'twilio', detail: r.ok ? 'sent' : `HTTP ${r.status}: ${txt.slice(0, 400)}` };
    }
    if (provider === 'fast2sms' && process.env.FAST2SMS_API_KEY) {
      const r = await fetch('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        headers: { authorization: process.env.FAST2SMS_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ route: 'q', message: body.slice(0, 900), language: 'english', flash: 0, numbers: digits.slice(-10) })
      });
      const txt = await r.text();
      return { ok: r.ok, provider: 'fast2sms', detail: r.ok ? 'sent' : `HTTP ${r.status}: ${txt.slice(0, 400)}` };
    }
  } catch (e) {
    return { ok: false, provider: provider || 'sms', detail: e.message };
  }
  return { ok: false, provider: provider || 'sms', notConfigured: true, detail: 'SMS provider set nahi hai (SMS_PROVIDER=twilio|fast2sms + keys). Message outbox me save hai.' };
}

async function sendMessage({ channel, to, body, studentId, kind, month }) {
  const entry = {
    id: nextId('msg'),
    channel,
    to: String(to || ''),
    body,
    studentId: studentId || null,
    kind: kind || 'manual',
    month: month || null,
    status: 'sending',
    createdAt: new Date().toISOString()
  };
  db.outbox.unshift(entry);
  if (db.outbox.length > 1000) db.outbox.length = 1000;
  save();
  const res = channel === 'whatsapp' ? await deliverWhatsApp(entry.to, body) : await deliverSms(entry.to, body);
  entry.provider = res.provider;
  entry.detail = res.detail;
  entry.status = res.ok ? 'sent' : res.notConfigured ? 'queued' : 'failed';
  entry.waLink = channel === 'whatsapp' ? waTextLink(entry.to, body) : '';
  if (res.ok) entry.sentAt = new Date().toISOString();
  save();
  return entry;
}

function reminderBody(kind, st, info) {
  const s = db.settings;
  const target = info.oldestDue || info.current;
  const vars = {
    name: st.name,
    library: s.libraryName,
    amount: '₹' + (info.totalDue || info.fee),
    fee: '₹' + info.fee,
    month: target ? target.label : monthLabel(monthKey(new Date())),
    dueDate: target ? target.dueDateLabel : '',
    seat: st.seatNo || '-',
    upi: upiLink(info.totalDue || info.fee, 'Library fee ' + (target ? target.label : '') + ' seat ' + (st.seatNo || ''))
  };
  const tpl = kind === 'overdue' ? s.tplOverdue : s.tplDueSoon;
  return fillTpl(tpl, vars);
}

async function sendReminder(st, kind, { force = false } = {}) {
  const info = feeInfo(st);
  const target = info.oldestDue || info.current;
  if (!target) return [];
  const body = reminderBody(kind, st, info);
  const key = `${st.id}|${target.month}|${kind}`;
  if (!force && db.reminders.some((r) => r.key === key)) return [];
  const sent = [];
  if (db.settings.whatsappEnabled && st.mobile) {
    sent.push(await sendMessage({ channel: 'whatsapp', to: st.mobile, body, studentId: st.id, kind, month: target.month }));
  }
  if (db.settings.smsEnabled && st.mobile) {
    sent.push(await sendMessage({ channel: 'sms', to: st.mobile, body, studentId: st.id, kind, month: target.month }));
  }
  db.reminders.unshift({ key, studentId: st.id, kind, month: target.month, at: new Date().toISOString() });
  db.reminders = db.reminders.slice(0, 3000);
  save();
  return sent;
}

let reminderRun = null;
async function runReminders({ force = false } = {}) {
  if (reminderRun) return reminderRun;
  reminderRun = (async () => {
    const out = [];
    const today = new Date();
    for (const st of db.students) {
      if (st.active === false) continue;
      const info = feeInfo(st, today);
      const status = info.current ? info.current.status : 'na';
      let kind = null;
      if (info.overdueMonths > 0) kind = 'overdue';
      else if (status === 'due_soon') kind = 'due_soon';
      if (!kind) continue;
      try {
        const r = await sendReminder(st, kind, { force });
        if (r.length) out.push({ studentId: st.id, name: st.name, kind, messages: r.length });
      } catch (e) {
        out.push({ studentId: st.id, name: st.name, error: e.message });
      }
    }
    return out;
  })();
  try {
    return await reminderRun;
  } finally {
    reminderRun = null;
  }
}

/* ----------------------------------------------------------------- routes */
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

function ok(res, data) {
  res.json({ ok: true, ...data });
}
function bad(res, code, msg) {
  res.status(code).json({ ok: false, error: msg });
}
function requireAdmin(req, res, next) {
  const s = sessionOf(req);
  if (!s || s.role !== 'admin') return bad(res, 401, 'Admin login zaroori hai');
  next();
}
function requireStudent(req, res, next) {
  const s = sessionOf(req);
  if (!s || s.role !== 'student') return bad(res, 401, 'Student login zaroori hai');
  const st = db.students.find((x) => x.id === s.sid);
  if (!st || st.active === false) return bad(res, 401, 'Account active nahi hai');
  req.student = st;
  next();
}

function publicStudent(st) {
  const info = feeInfo(st);
  return {
    id: st.id,
    name: st.name,
    mobile: st.mobile,
    email: st.email || '',
    address: st.address || '',
    parentName: st.parentName || '',
    parentMobile: st.parentMobile || '',
    seatNo: st.seatNo || null,
    joinDate: st.joinDate || '',
    monthlyFee: feeOf(st),
    active: st.active !== false,
    notes: st.notes || '',
    fee: {
      status: info.status,
      totalDue: info.totalDue,
      overdueMonths: info.overdueMonths,
      current: info.current,
      unpaid: info.unpaid,
      months: info.months.slice(-6),
      paidTotal: info.paidTotal
    }
  };
}

function seatsView() {
  const total = Math.max(1, Number(db.settings.totalSeats) || 100);
  const out = [];
  for (let i = 1; i <= total; i++) {
    const st = db.students.find((s) => Number(s.seatNo) === i && s.active !== false);
    let status = 'free';
    if (st) {
      const info = feeInfo(st);
      status = info.totalDue > 0 ? (info.overdueMonths > 0 ? 'overdue' : 'due') : 'occupied';
    }
    out.push({
      seat: i,
      status,
      student: st ? { id: st.id, name: st.name, mobile: st.mobile, joinDate: st.joinDate, totalDue: feeInfo(st).totalDue } : null
    });
  }
  return out;
}

/* --- auth --- */
app.post('/api/login', (req, res) => {
  const { role, username, password, mobile } = req.body || {};
  if (role === 'admin') {
    if (safeEq(username || '', ADMIN_USER) && safeEq(password || '', ADMIN_PASS)) {
      res.setHeader('Set-Cookie', `sess=${sign({ role: 'admin', exp: Date.now() + 30 * 86400000 })}; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000`);
      return ok(res, { role: 'admin', name: 'Admin' });
    }
    return bad(res, 401, 'Galat username ya password');
  }
  const st = db.students.find((s) => String(s.mobile).replace(/\D/g, '').slice(-10) === String(mobile || '').replace(/\D/g, '').slice(-10) && s.active !== false);
  if (!st) return bad(res, 401, 'Is mobile number ka koi student nahi mila');
  const pw = password || '';
  const expect = st.passwordHash || hashPw(st.mobile, st.id);
  if (!safeEq(hashPw(pw, st.id), expect)) return bad(res, 401, 'Galat password');
  res.setHeader('Set-Cookie', `sess=${sign({ role: 'student', sid: st.id, exp: Date.now() + 30 * 86400000 })}; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000`);
  ok(res, { role: 'student', name: st.name });
});

app.post('/api/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'sess=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
  ok(res, {});
});

app.get('/api/me', (req, res) => {
  const s = sessionOf(req);
  if (!s) return ok(res, { role: null });
  if (s.role === 'admin') return ok(res, { role: 'admin', name: 'Admin', settings: publicSettings() });
  const st = db.students.find((x) => x.id === s.sid);
  if (!st || st.active === false) return ok(res, { role: null });
  ok(res, {
    role: 'student',
    name: st.name,
    student: publicStudent(st),
    settings: { libraryName: db.settings.libraryName, monthlyFee: db.settings.monthlyFee, dueDay: db.settings.dueDay },
    payments: db.payments.filter((p) => p.studentId === st.id).slice(0, 12).map(publicPayment)
  });
});

function publicSettings() {
  const s = db.settings;
  return {
    libraryName: s.libraryName,
    ownerName: s.ownerName,
    ownerMobile: s.ownerMobile,
    address: s.address,
    totalSeats: s.totalSeats,
    monthlyFee: s.monthlyFee,
    dueDay: s.dueDay,
    reminderDaysBefore: s.reminderDaysBefore,
    upiId: s.upiId,
    upiName: s.upiName,
    autoReminders: s.autoReminders,
    whatsappEnabled: s.whatsappEnabled,
    smsEnabled: s.smsEnabled,
    tplDueSoon: s.tplDueSoon,
    tplOverdue: s.tplOverdue,
    providers: {
      whatsapp: Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID),
      sms: Boolean(
        (process.env.SMS_PROVIDER === 'twilio' && process.env.TWILIO_SID && process.env.TWILIO_TOKEN && process.env.TWILIO_FROM) ||
          (process.env.SMS_PROVIDER === 'fast2sms' && process.env.FAST2SMS_API_KEY)
      ),
      smsProvider: process.env.SMS_PROVIDER || '',
      whatsappTemplate: process.env.WHATSAPP_TEMPLATE_NAME || ''
    },
    version: APP_VERSION,
    buildStamp: BUILD_STAMP
  };
}

/* --- admin: dashboard --- */
app.get('/api/admin/overview', requireAdmin, (req, res) => {
  const seats = seatsView();
  const active = db.students.filter((s) => s.active !== false);
  const thisMonth = monthKey(new Date());
  let collectedThisMonth = 0;
  let totalDue = 0;
  let overdueStudents = 0;
  const overdueList = [];
  for (const st of active) {
    const info = feeInfo(st);
    totalDue += info.totalDue;
    if (info.overdueMonths > 0) {
      overdueStudents++;
      overdueList.push({ id: st.id, name: st.name, mobile: st.mobile, seatNo: st.seatNo, totalDue: info.totalDue, oldest: info.oldestDue });
    }
  }
  for (const p of db.payments) {
    if (p.status === 'verified' && p.month === thisMonth) collectedThisMonth += Number(p.amount || 0);
  }
  const pendingPayments = db.payments.filter((p) => p.status === 'pending');
  ok(res, {
    settings: publicSettings(),
    stats: {
      totalSeats: seats.length,
      occupied: seats.filter((s) => s.status !== 'free').length,
      vacant: seats.filter((s) => s.status === 'free').length,
      students: active.length,
      collectedThisMonth,
      totalDue,
      overdueStudents,
      pendingClaims: pendingPayments.length,
      month: monthLabel(thisMonth)
    },
    overdueList: overdueList.sort((a, b) => b.totalDue - a.totalDue).slice(0, 20),
    pendingPayments: pendingPayments.map(publicPayment).slice(0, 20)
  });
});

function publicPayment(p) {
  const st = db.students.find((s) => s.id === p.studentId);
  return {
    id: p.id,
    studentId: p.studentId,
    studentName: p.studentName || (st ? st.name : 'Deleted student'),
    seatNo: st ? st.seatNo : null,
    mobile: st ? st.mobile : '',
    amount: p.amount,
    month: p.month,
    monthLabel: p.month ? monthLabel(p.month) : '',
    mode: p.mode,
    utr: p.utr || '',
    status: p.status,
    note: p.note || '',
    createdAt: p.createdAt,
    verifiedAt: p.verifiedAt || null,
    source: p.source || 'admin'
  };
}

/* --- admin: students --- */
app.get('/api/students', requireAdmin, (req, res) => {
  const q = (req.query.q || '').toString().toLowerCase().trim();
  let list = db.students.slice();
  if (q) {
    list = list.filter((s) =>
      [s.name, s.mobile, s.email, s.parentName, s.parentMobile, s.address, s.seatNo].filter(Boolean).join(' ').toLowerCase().includes(q)
    );
  }
  list.sort((a, b) => (Number(a.seatNo) || 999) - (Number(b.seatNo) || 999));
  ok(res, { students: list.map(publicStudent), seats: seatsView() });
});

function validateStudent(body, existingId) {
  const name = String(body.name || '').trim();
  const mobile = String(body.mobile || '').replace(/\D/g, '');
  if (name.length < 2) return 'Student ka naam zaroori hai';
  if (mobile.length < 10) return 'Mobile number 10 digit ka hona chahiye';
  const seatNo = body.seatNo === '' || body.seatNo === null || body.seatNo === undefined ? null : Number(body.seatNo);
  if (seatNo !== null) {
    const total = Number(db.settings.totalSeats) || 100;
    if (!Number.isInteger(seatNo) || seatNo < 1 || seatNo > total) return `Seat number 1 se ${total} ke beech hona chahiye`;
    const taken = db.students.find((s) => Number(s.seatNo) === seatNo && s.active !== false && s.id !== existingId);
    if (taken) return `Seat ${seatNo} pehle se ${taken.name} ke paas hai`;
  }
  const dup = db.students.find((s) => s.id !== existingId && s.active !== false && String(s.mobile).replace(/\D/g, '').slice(-10) === mobile.slice(-10));
  if (dup) return `Ye mobile number pehle se ${dup.name} ke naam par hai`;
  const email = String(body.email || '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Email sahi nahi hai';
  const parentMobile = String(body.parentMobile || '').replace(/\D/g, '');
  if (parentMobile && parentMobile.length < 10) return 'Parent ka mobile 10 digit ka hona chahiye';
  const fee = body.monthlyFee === '' || body.monthlyFee === null || body.monthlyFee === undefined ? 0 : Number(body.monthlyFee);
  if (fee < 0 || Number.isNaN(fee)) return 'Monthly fee sahi nahi hai';
  return null;
}

app.post('/api/students', requireAdmin, (req, res) => {
  const b = req.body || {};
  const err = validateStudent(b, null);
  if (err) return bad(res, 400, err);
  const id = nextId('student');
  const pw = b.password && String(b.password).length >= 4 ? String(b.password) : String(b.mobile).replace(/\D/g, '').slice(-6);
  const st = {
    id,
    name: String(b.name).trim(),
    mobile: String(b.mobile).replace(/\D/g, '').slice(-10),
    email: String(b.email || '').trim(),
    address: String(b.address || '').trim(),
    parentName: String(b.parentName || '').trim(),
    parentMobile: String(b.parentMobile || '').replace(/\D/g, '').slice(-10),
    seatNo: b.seatNo === '' || b.seatNo === null || b.seatNo === undefined ? null : Number(b.seatNo),
    joinDate: b.joinDate || new Date().toISOString().slice(0, 10),
    monthlyFee: Number(b.monthlyFee || 0),
    notes: String(b.notes || ''),
    active: true,
    passwordHash: hashPw(pw, id),
    tempPassword: pw,
    createdAt: new Date().toISOString()
  };
  db.students.push(st);
  save();
  ok(res, { student: publicStudent(st), tempPassword: pw });
});

app.put('/api/students/:id', requireAdmin, (req, res) => {
  const st = db.students.find((s) => s.id === req.params.id);
  if (!st) return bad(res, 404, 'Student nahi mila');
  const b = req.body || {};
  const merged = { ...st, ...b };
  const err = validateStudent(merged, st.id);
  if (err) return bad(res, 400, err);
  st.name = String(merged.name).trim();
  st.mobile = String(merged.mobile).replace(/\D/g, '').slice(-10);
  st.email = String(merged.email || '').trim();
  st.address = String(merged.address || '').trim();
  st.parentName = String(merged.parentName || '').trim();
  st.parentMobile = String(merged.parentMobile || '').replace(/\D/g, '').slice(-10);
  st.seatNo = merged.seatNo === '' || merged.seatNo === null || merged.seatNo === undefined ? null : Number(merged.seatNo);
  st.joinDate = merged.joinDate || st.joinDate;
  st.monthlyFee = Number(merged.monthlyFee || 0);
  st.notes = String(merged.notes || '');
  if (b.active !== undefined) st.active = Boolean(b.active);
  if (b.password && String(b.password).length >= 4) {
    st.passwordHash = hashPw(String(b.password), st.id);
    st.tempPassword = String(b.password);
  }
  save();
  ok(res, { student: publicStudent(st) });
});

app.delete('/api/students/:id', requireAdmin, (req, res) => {
  const idx = db.students.findIndex((s) => s.id === req.params.id);
  if (idx < 0) return bad(res, 404, 'Student nahi mila');
  const st = db.students[idx];
  st.active = false;
  st.seatNo = null;
  st.leftAt = new Date().toISOString();
  save();
  ok(res, { archived: st.id });
});

app.get('/api/students/:id', requireAdmin, (req, res) => {
  const st = db.students.find((s) => s.id === req.params.id);
  if (!st) return bad(res, 404, 'Student nahi mila');
  const info = feeInfo(st);
  ok(res, {
    student: publicStudent(st),
    fee: info,
    payments: db.payments.filter((p) => p.studentId === st.id).map(publicPayment),
    messages: db.outbox.filter((m) => m.studentId === st.id).slice(0, 20)
  });
});

/* --- seats --- */
app.get('/api/seats', requireAdmin, (req, res) => ok(res, { seats: seatsView(), total: Number(db.settings.totalSeats) || 100 }));

/* --- fees table --- */
app.get('/api/fees', requireAdmin, (req, res) => {
  const month = (req.query.month || monthKey(new Date())).toString();
  const rows = db.students
    .filter((s) => s.active !== false)
    .map((st) => {
      const info = feeInfo(st);
      const row = info.months.find((m) => m.month === month);
      return {
        id: st.id,
        name: st.name,
        seatNo: st.seatNo,
        mobile: st.mobile,
        fee: info.fee,
        month,
        monthLabel: monthLabel(month),
        status: row ? row.status : 'na',
        paid: row ? row.paid : 0,
        balance: row ? row.balance : 0,
        dueDateLabel: row ? row.dueDateLabel : '',
        totalDue: info.totalDue
      };
    })
    .sort((a, b) => (Number(a.seatNo) || 999) - (Number(b.seatNo) || 999));
  ok(res, { month, monthLabel: monthLabel(month), rows });
});

/* --- payments --- */
app.get('/api/payments', requireAdmin, (req, res) => {
  const status = (req.query.status || '').toString();
  let list = db.payments.slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  if (status) list = list.filter((p) => p.status === status);
  ok(res, { payments: list.slice(0, 300).map(publicPayment) });
});

function recordPayment({ studentId, amount, month, mode, utr, note, source, status }) {
  const st = db.students.find((s) => s.id === studentId);
  const p = {
    id: nextId('payment'),
    studentId,
    studentName: st ? st.name : 'Deleted student',
    amount: Number(amount),
    month,
    mode: mode || 'upi',
    utr: utr || '',
    note: note || '',
    status: status || 'pending',
    source: source || 'admin',
    createdAt: new Date().toISOString()
  };
  db.payments.unshift(p);
  save();
  return p;
}

app.post('/api/payments', requireAdmin, (req, res) => {
  const { studentId, amount, month, mode, utr, note } = req.body || {};
  const st = db.students.find((s) => s.id === studentId);
  if (!st) return bad(res, 400, 'Student nahi mila');
  const amt = Number(amount);
  if (!amt || amt <= 0) return bad(res, 400, 'Amount sahi daalein');
  const m = /^\d{4}-\d{2}$/.test(String(month || '')) ? month : monthKey(new Date());
  const p = recordPayment({ studentId, amount: amt, month: m, mode: mode || 'cash', utr, note, source: 'admin', status: 'verified' });
  p.verifiedAt = new Date().toISOString();
  save();
  ok(res, { payment: publicPayment(p) });
});

app.post('/api/payments/:id/verify', requireAdmin, (req, res) => {
  const p = db.payments.find((x) => x.id === req.params.id);
  if (!p) return bad(res, 404, 'Payment nahi mila');
  p.status = 'verified';
  p.verifiedAt = new Date().toISOString();
  save();
  ok(res, { payment: publicPayment(p) });
});

app.post('/api/payments/:id/reject', requireAdmin, (req, res) => {
  const p = db.payments.find((x) => x.id === req.params.id);
  if (!p) return bad(res, 404, 'Payment nahi mila');
  p.status = 'rejected';
  p.rejectReason = String((req.body || {}).reason || '');
  save();
  ok(res, { payment: publicPayment(p) });
});

/* --- student portal --- */
app.get('/api/my', requireStudent, (req, res) => {
  const st = req.student;
  const info = feeInfo(st);
  ok(res, {
    student: publicStudent(st),
    fee: info,
    payments: db.payments.filter((p) => p.studentId === st.id).map(publicPayment),
    settings: publicSettings()
  });
});

app.get('/api/my/qr', requireStudent, async (req, res) => {
  const st = req.student;
  const info = feeInfo(st);
  const amount = Number(req.query.amount || info.totalDue || info.fee);
  if (!db.settings.upiId) return bad(res, 400, 'Admin ne UPI ID set nahi ki hai');
  const link = upiLink(amount, 'Fee ' + (st.name || '') + ' seat ' + (st.seatNo || ''));
  const dataUrl = await QRCode.toDataURL(link, { width: 320, margin: 1 });
  ok(res, { amount, link, qr: dataUrl, upiId: db.settings.upiId, upiName: db.settings.upiName || db.settings.libraryName });
});

app.post('/api/my/claim', requireStudent, (req, res) => {
  const st = req.student;
  const info = feeInfo(st);
  const amount = Number((req.body || {}).amount || info.totalDue);
  const month = /^\d{4}-\d{2}$/.test(String((req.body || {}).month || '')) ? req.body.month : (info.oldestDue ? info.oldestDue.month : monthKey(new Date()));
  const utr = String((req.body || {}).utr || '').trim();
  if (!amount || amount <= 0) return bad(res, 400, 'Amount sahi nahi hai');
  if (utr.length < 6) return bad(res, 400, 'UPI reference / UTR number daalein (kam se kam 6 digit)');
  const dup = db.payments.find((p) => p.utr === utr && p.studentId === st.id);
  if (dup) return bad(res, 400, 'Ye UTR pehle se submit ho chuka hai');
  const p = recordPayment({ studentId: st.id, amount, month, mode: 'upi', utr, note: 'Student ne khud submit kiya', source: 'student', status: 'pending' });
  ok(res, { payment: publicPayment(p), message: 'Payment submit ho gaya. Admin verify karega, uske baad app me paid dikhega.' });
});

/* --- QR for admin (per student) --- */
app.get('/api/upi/qr', requireAdmin, async (req, res) => {
  const amount = Number(req.query.amount || 0);
  const note = String(req.query.note || 'Library fee');
  if (!db.settings.upiId) return bad(res, 400, 'Pehle Settings me UPI ID daalein');
  const link = upiLink(amount, note);
  const dataUrl = await QRCode.toDataURL(link, { width: 320, margin: 1 });
  ok(res, { amount, link, qr: dataUrl, upiId: db.settings.upiId });
});

/* --- reminders --- */
app.post('/api/reminders/run', requireAdmin, async (req, res) => {
  const force = Boolean((req.body || {}).force);
  const result = await runReminders({ force });
  ok(res, { ran: result.length, result });
});

app.post('/api/reminders/student/:id', requireAdmin, async (req, res) => {
  const st = db.students.find((s) => s.id === req.params.id);
  if (!st) return bad(res, 404, 'Student nahi mila');
  const info = feeInfo(st);
  const kind = info.overdueMonths > 0 ? 'overdue' : 'due_soon';
  const msgs = await sendReminder(st, kind, { force: true });
  if (!msgs.length) return bad(res, 400, 'WhatsApp/SMS off hai ya mobile number nahi hai');
  ok(res, { messages: msgs });
});

app.post('/api/reminders/preview', requireAdmin, (req, res) => {
  const { studentId, kind } = req.body || {};
  const st = db.students.find((s) => s.id === studentId) || db.students[0];
  if (!st) return bad(res, 400, 'Koi student nahi hai');
  const info = feeInfo(st);
  ok(res, { body: reminderBody(kind === 'overdue' ? 'overdue' : 'due_soon', st, info) });
});

app.get('/api/outbox', requireAdmin, (req, res) => ok(res, { messages: db.outbox.slice(0, 200) }));

/* --- settings --- */
app.get('/api/settings', requireAdmin, (req, res) => ok(res, { settings: publicSettings() }));

app.put('/api/settings', requireAdmin, (req, res) => {
  const b = req.body || {};
  const s = db.settings;
  const num = (v, d) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? d : Number(v));
  s.libraryName = String(b.libraryName ?? s.libraryName).slice(0, 80);
  s.ownerName = String(b.ownerName ?? s.ownerName).slice(0, 80);
  s.ownerMobile = String(b.ownerMobile ?? s.ownerMobile).slice(0, 20);
  s.address = String(b.address ?? s.address).slice(0, 300);
  s.totalSeats = Math.min(Math.max(num(b.totalSeats, s.totalSeats), 1), 2000);
  s.monthlyFee = Math.max(num(b.monthlyFee, s.monthlyFee), 0);
  s.dueDay = Math.min(Math.max(num(b.dueDay, s.dueDay), 1), 28);
  s.reminderDaysBefore = Math.min(Math.max(num(b.reminderDaysBefore, s.reminderDaysBefore), 0), 30);
  s.upiId = String(b.upiId ?? s.upiId).trim().slice(0, 60);
  s.upiName = String(b.upiName ?? s.upiName).slice(0, 60);
  s.autoReminders = Boolean(b.autoReminders ?? s.autoReminders);
  s.whatsappEnabled = Boolean(b.whatsappEnabled ?? s.whatsappEnabled);
  s.smsEnabled = Boolean(b.smsEnabled ?? s.smsEnabled);
  if (b.tplDueSoon) s.tplDueSoon = String(b.tplDueSoon).slice(0, 900);
  if (b.tplOverdue) s.tplOverdue = String(b.tplOverdue).slice(0, 900);
  save();
  ok(res, { settings: publicSettings() });
});

app.get('/api/version', (req, res) => ok(res, { version: APP_VERSION, build: BUILD_STAMP }));

/* --------------------------------------------------------------- static */
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

/* ------------------------------------------------------------ scheduler */
function startScheduler() {
  const tick = async () => {
    if (!db.settings.autoReminders) return;
    try {
      const r = await runReminders({ force: false });
      if (r.length) console.log('[reminders]', new Date().toISOString(), 'sent for', r.length, 'students');
    } catch (e) {
      console.error('[reminders] failed', e.message);
    }
  };
  setTimeout(tick, 20000);
  setInterval(tick, 6 * 60 * 60 * 1000);
}

app.listen(PORT, () => {
  console.log(`SeatWise Library v${APP_VERSION} (${BUILD_STAMP}) running on http://localhost:${PORT}`);
  console.log(`Data file: ${DB_FILE}`);
  if (ADMIN_PASS === 'admin123') console.log('NOTE: default admin password is admin123 — ADMIN_PASS env se badal dein.');
  startScheduler();
});
