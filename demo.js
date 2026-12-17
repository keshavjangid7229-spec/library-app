/**
 * Demo data loader — `node demo.js` (server band ho ya na ho, data file direct likhta hai).
 * Chalane se pehle: server band karein (Ctrl+C), phir `node demo.js` chala kar server start karein.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
fs.mkdirSync(DATA_DIR, { recursive: true });

const hashPw = (pw, salt) => crypto.createHash('sha256').update(String(salt) + '::' + String(pw)).digest('hex');

const today = new Date();
const mk = (y, m, d) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0'); // local date, UTC shift nahi
const monthKey = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');

const people = [
  ['Rahul Verma', '9876543210', 1, 600, 'Mr Suresh Verma', '9876500001', '12/A, Jawahar Nagar, Jaipur', 'rahul.verma@mail.com'],
  ['Priya Singh', '9812345678', 2, 600, 'Mr Mahesh Singh', '9876500002', '45, Malviya Nagar, Jaipur', 'priya.singh@mail.com'],
  ['Amit Kumar', '9900112233', 3, 800, 'Mr Rakesh Kumar', '9876500003', '7, Tonk Road, Jaipur', 'amit.kumar@mail.com'],
  ['Sneha Sharma', '9765432100', 4, 600, 'Mrs Kiran Sharma', '9876500004', '88, Civil Lines, Jaipur', 'sneha.sharma@mail.com'],
  ['Mohit Yadav', '9988776655', 5, 600, 'Mr Dinesh Yadav', '9876500005', 'B-14, Mansarovar, Jaipur', 'mohit.yadav@mail.com'],
  ['Anjali Gupta', '9911223344', 6, 700, 'Mr Vinod Gupta', '9876500006', '23, Vaishali Nagar, Jaipur', 'anjali.gupta@mail.com'],
  ['Vikas Meena', '9822334455', 7, 600, 'Mr Ram Meena', '9876500007', '5, Gopalpura, Jaipur', 'vikas.meena@mail.com'],
  ['Pooja Jain', '9833445566', 8, 600, 'Mr Anil Jain', '9876500008', '31, Shastri Nagar, Jaipur', 'pooja.jain@mail.com']
];

const db = {
  settings: {
    libraryName: 'Sharma Study Point',
    ownerName: 'Rajesh Sharma',
    ownerMobile: '9876540000',
    address: 'Plot 12, Jawahar Nagar, Jaipur',
    totalSeats: 100,
    monthlyFee: 600,
    dueDay: 5,
    reminderDaysBefore: 3,
    graceDays: 0,
    upiId: 'sharmastudy@ybl',
    upiName: 'Sharma Study Point',
    autoReminders: true,
    whatsappEnabled: true,
    smsEnabled: true,
    tplDueSoon: 'Hello {name}, aapki {library} ki fees ({amount}) {month} ke liye {dueDate} ko due hai. Seat {seat}. UPI se turant pay karein: {upi}\n- {library}',
    tplOverdue: 'Hello {name}, {library} me {month} ki fees ({amount}) pending hai (due date {dueDate} thi). Seat {seat}. Kripya jaldi pay karein: {upi}\n- {library}'
  },
  students: [],
  payments: [],
  outbox: [],
  reminders: [],
  seq: { student: 0, payment: 0, msg: 0 }
};

people.forEach(([name, mobile, seat, fee, pname, pmobile, addr, email], i) => {
  const id = 's' + (i + 1);
  db.seq.student = i + 1;
  db.students.push({
    id, name, mobile, email, address: addr, parentName: pname, parentMobile: pmobile,
    seatNo: seat, joinDate: mk(today.getFullYear(), today.getMonth(), 1), // pichhle mahine ki 1 tareekh
    monthlyFee: fee, notes: '', active: true,
    passwordHash: hashPw(mobile.slice(-6), id), tempPassword: mobile.slice(-6),
    createdAt: new Date().toISOString()
  });
});

// last month paid for first 4 students, this month paid for first 2
const lastMonth = monthKey(new Date(today.getFullYear(), today.getMonth() - 1, 1));
const thisMonth = monthKey(today);
let pid = 0;
const pay = (sid, month, amount, mode, utr) => {
  pid++;
  db.seq.payment = pid;
  db.payments.push({
    id: 'p' + pid, studentId: sid, studentName: db.students.find((s) => s.id === sid).name,
    amount, month, mode, utr: utr || '', note: '', status: 'verified', source: 'admin',
    createdAt: new Date().toISOString(), verifiedAt: new Date().toISOString()
  });
};
db.students.slice(0, 4).forEach((s) => pay(s.id, lastMonth, s.monthlyFee, 'cash'));
db.students.slice(0, 2).forEach((s) => pay(s.id, thisMonth, s.monthlyFee, 'upi', '4' + (100000000000 + Math.floor(Math.random() * 899999999999))));

// one pending UPI claim from a student
pid++;
db.seq.payment = pid;
db.payments.push({
  id: 'p' + pid, studentId: 's5', studentName: 'Mohit Yadav', amount: 600, month: thisMonth,
  mode: 'upi', utr: '412398765432', note: 'Student ne khud submit kiya', status: 'pending',
  source: 'student', createdAt: new Date().toISOString()
});

fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
console.log('Demo data ready:', db.students.length, 'students,', db.payments.length, 'payments.');
console.log('Admin: admin / admin123  |  Student: 9876543210 / 543210');
