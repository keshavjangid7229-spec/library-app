# SeatWise Library

Library seat + fees manager — 100 (ya jitni bhi) seats, student details, monthly fees,
UPI QR se payment, aur WhatsApp/SMS par automatic fee reminders.

Sab kuch ek hi Node.js app me hai. Koi paid service zaroori nahi — data aapke apne
computer/server ki `data/db.json` file me rehta hai. Sirf auto WhatsApp/SMS bhejne ke liye
apna provider account chahiye (details neeche).

---

## 1. Kaise chalayein

```bash
npm install        # ek hi baar
npm start          # http://localhost:4000
```

Browser me `http://localhost:4000` kholein.

**Pehla login**

| Kaun | Username / Mobile | Password |
|---|---|---|
| Admin | `admin` | `admin123` |
| Student | uska mobile number | mobile ke last 6 digit (admin badal sakta hai) |

> Pehli baar login karke **Settings** me apni library ka naam, UPI ID, monthly fee aur
> due date zaroor bhar dein. Admin password badalne ke liye `ADMIN_PASS` env variable
> set karein (neeche `.env` section).

Demo data dekhna ho to (8 sample students, kuch paid, kuch overdue):

```bash
# server band karein (Ctrl+C), phir:
node demo.js
npm start
```

---

## 2. App me kya kya hai

**Admin panel**
- **Dashboard** — kitni seat bhari, kitna paisa aaya, kul kitna due, kaun overdue, kaunse UPI claim verify karne hain
- **Seats** — 1 se 100 ka seat map; har seat ka rang batata hai paid / due / overdue / khaali. Seat par click karke student add ya open karein
- **Students** — naam, mobile, email, address, parent ka naam + mobile, join date, monthly fee; search; edit; archive
- **Payments** — student ke UPI claim (UTR ke saath) verify/reject karein; cash/UPI entry manually bhi kar sakte hain
- **Reminders** — sab overdue students ko ek click me WhatsApp + SMS; message log (kis ko kya gaya, gaya ya queue me hai)
- **Settings** — library details, total seats, default fee, due day, reminder kitne din pehle, UPI ID, message templates

**Student portal** (student apne mobile se login karega)
- Apni seat, monthly fee, kaunse mahine pending hain, due date
- **UPI QR** — amount ke saath QR, GPay/PhonePe/Paytm se scan karke pay
- Payment ke baad **UTR submit** — admin verify karega, phir app me "Paid" dikhega
- Apni payment history

---

## 3. Payment kaise kaam karta hai

1. Settings me apni **UPI ID** (jaise `9876543210@ybl`) aur payee name daalein.
2. Student portal (ya admin me student kholke "UPI QR") par amount ke saath QR banta hai.
   QR ek standard UPI link hai: `upi://pay?pa=...&am=...&cu=INR`.
3. Student pay karta hai, UPI app se **UTR / transaction ID** copy karke app me submit karta hai.
4. Admin **Payments** me wo claim dekhta hai → **Verify** dabata hai → student ka wo mahina "Paid" ho jata hai.

**Zaroori baat:** sirf UPI QR se payment *aana* app ko khud pata nahi chalta — bank/UPI app
koi confirmation nahi bhejta. Isliye UTR submit + admin verify ka step hai. Agar aap chahte hain
ki paisa aate hi app **khud** update ho jaye, to payment gateway (Razorpay/Cashfree) jodna padta hai —
wo paid service hai aur uska webhook server par set karna hota hai. Ye app uske liye taiyar hai
(payment record + verify ka flow already hai), par gateway integration alag se jodni padegi.

---

## 4. WhatsApp / SMS auto-send

Reminders bhejne ke liye `.env` file banayein (project folder me) — `.env.example` ko copy karke:

```bash
cp .env.example .env
```

### WhatsApp (Meta WhatsApp Cloud API)
1. [developers.facebook.com](https://developers.facebook.com) par app banayein → WhatsApp product add karein.
2. Phone number ID aur permanent access token lein.
3. `.env` me daalein: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`.
4. **Template zaroori hai:** business ki taraf se bheja gaya pehla message approved template hi ho sakta hai.
   Meta Business Manager → WhatsApp → Message Templates me fee reminder ka template banwayein,
   uska naam `WHATSAPP_TEMPLATE_NAME` me daalein. (Template ke body me ek variable `{{1}}` rakhein —
   app poora message usi me bhejta hai.)

### SMS (India)
Do options supported hain:
- **Fast2SMS** — `SMS_PROVIDER=fast2sms`, `FAST2SMS_API_KEY=...` (sasta, India ke liye aasan)
- **Twilio** — `SMS_PROVIDER=twilio`, `TWILIO_SID`, `TWILIO_TOKEN`, `TWILIO_FROM`

> India me SMS bhejne ke liye DLT registration (TRAI) chahiye hoti hai — sender ID aur
> template approve karana padta hai. Ye provider ke dashboard se hota hai, app se nahi.

### Keys na hone par kya hota hai
Kuch bhi crash nahi hota. Message **Outbox** me save ho jata hai, status `Queued` dikhta hai,
aur aap "Copy" ya WhatsApp ka "Open" button se message khud bhej sakte hain. Keys daalne ke
baad wahi reminders automatic jane lagte hain.

### Auto reminder kab chalta hai
- Server chalu hone ke 20 second baad, phir har 6 ghante me.
- Jab student ka fee due date (Settings ka "Fee due day") aane wala ho (`reminderDaysBefore` din pehle) → *due soon* message.
- Due date nikal jaye → *overdue* message.
- Ek student ko ek mahine ke liye ek hi type ka message dobara nahi jata (duplicate nahi).

---

## 5. `.env` variables

| Variable | Kaam |
|---|---|
| `PORT` | App ka port (default 4000) |
| `ADMIN_USER`, `ADMIN_PASS` | Admin login (default admin / admin123 — **badal dein**) |
| `SESSION_SECRET` | Login cookie sign karne ki key (na dein to app khud bana leta hai) |
| `DATA_DIR` | Data file kahan rakhein (default `./data`) |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` | WhatsApp Cloud API |
| `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG` | Approved template ka naam + language code |
| `SMS_PROVIDER`, `FAST2SMS_API_KEY` ya `TWILIO_SID`/`TWILIO_TOKEN`/`TWILIO_FROM` | SMS |

---

## 6. Data aur backup

- Sab data `data/db.json` me hai (settings, students, payments, message log).
- Backup = us file ki copy. Roz ek copy rakh lein.
- `data/secret.key` login cookies ke liye hai — ise delete na karein (delete karne par sab logout ho jayenge).

---

## 7. Internet par kaise le jayein (taaki students phone se login kar sakein)

App aapke computer par chalta hai. Students tak pahunchane ke liye:

- **Sabse aasan:** kisi VPS (DigitalOcean/Hetzner ~₹400-800/mahina) par ye folder copy karein,
  `npm install` + `npm start` chalein, aur `pm2` se hamesha chalu rakhein. Ek domain jod dein.
- **Ya:** Cloudflare Tunnel / ngrok se apne computer ko temporary URL dein (testing ke liye theek).
- **HTTPS zaroori hai** — student ka password aur data plain HTTP par na bhejein.

`.env` me strong `ADMIN_PASS` aur `SESSION_SECRET` rakhein.

---

## 8. Files

```
server.js          API + fee logic + reminders + UPI QR
public/index.html  app ka page
public/app.js      frontend (admin + student)
public/styles.css  design
demo.js            sample data loader
data/db.json       aapka data (pehli baar khud ban jata hai)
```
