# Hospital OS: AI-Powered Hospital Management System

A hospital management system for the OPD of one hospital. Patients book online, check in with a QR code, and get their prescription, lab reports and reminders in their account. The doctor just talks: speech is transcribed in the browser with Whisper, and an LLM turns the unstructured dictation into a structured clinical note, e-prescription and lab orders for the doctor to review and sign.

Shown on a fictional demo hospital (Sunrise Multispeciality Hospital, Rohtak). Not for real medical use.

## What it does

| Who | What they get |
|---|---|
| **Patient** | Book an OPD token (department → doctor → day → slot), pay the fee online (Razorpay: UPI QR, UPI apps, cards), then get the check-in QR, live queue position, cancel, visit history with a plain-language summary (English or Hindi), prescriptions, lab reports, medicine and revisit reminders, one-tap export of all reminders to the phone calendar (.ics) |
| **Check-in kiosk** | Scan the booking QR (camera, `BarcodeDetector`) or type the 8-character code. Only paid tokens can check in. Replaces the registration counter |
| **TV queue screen** | "Now serving" and next tokens per doctor. Tokens only, never names |
| **Reception** | Today's tokens for every doctor with payment status, mark cash received, walk-in registration (next free slot, checked in at once), mark "didn't come" |
| **Doctor** | Today's queue, call next, the patient's past visits and reports, **AI scribe**: record → transcript → structured note → edit → sign |
| **Pharmacy** | Prescriptions appear the moment the doctor signs; mark dispensed |
| **Lab** | Pending test orders; upload a PDF or image report and it reaches the patient and doctor at once |

## How a visit reduces staff work

| Step | Paper OPD | HMS |
|---|---|---|
| Registration | Counter queue, handwritten slip | Online booking or walk-in in one form |
| Arrival | Reception writes the slip | QR self check-in at the kiosk |
| Waiting | Names called out | TV screen and live position on the phone |
| Consultation | Doctor writes; patient forgets half | Doctor speaks; AI drafts note, prescription, tests and patient summary |
| Pharmacy / lab | Re-reading handwriting, paper reports | E-prescription and lab orders arrive digitally; reports go to the patient's account |
| Follow-up | Patient forgets | Medicine and revisit reminders in the app and phone calendar |

## AI clinical scribe (NLP on unstructured clinical data)

1. **Speech to text in the browser.** `public/whisper-worker.js` runs Whisper Base or Tiny with transformers.js in a Web Worker (WebGPU, falling back to WASM). The model downloads once and is cached; audio never leaves the doctor's device. Hindi/Hinglish dictation is translated to English.
2. **Transcript to structured note.** `apps/api/src/services/scribe.ts` sends the transcript to Llama 3.3 70B (Groq, JSON mode, temperature 0) and validates the output with a zod schema: SOAP note, diagnosis, medicines (dose, 1-0-1 frequency, timing, days), lab tests, follow-up days and a patient summary.
3. **Hallucination guard.** Any medicine or test the transcript never mentions is flagged and highlighted before the doctor signs.
4. **Doctor in the loop.** Nothing reaches the patient, pharmacy or lab until the doctor edits and signs.

## Payments

1. Patient taps **Pay** on their token. The API creates a Razorpay order for the doctor's fee (`POST /payments/order`).
2. Razorpay Checkout opens with a UPI QR, UPI apps and cards.
3. On success the API checks Razorpay's HMAC-SHA256 signature over `order_id|payment_id` and that the order belongs to that patient's token, then marks it paid. A made-up payment id cannot mark a token paid.
4. Only then does the check-in QR appear, and the kiosk accepts only paid tokens. Cash patients pay at the desk; reception taps "received" and their QR appears.

Without Razorpay keys the app still works: online payment shows "pay at the desk" and reception marks payments.

## Architecture

```
apps/web  Next.js 16 + TypeScript + Tailwind, static export → Cloudflare (Workers static assets)
          └─ public/whisper-worker.js   Whisper in the browser (transformers.js)
apps/api  Node.js + Express 5 + TypeScript → Render
          ├─ routes/     auth, opd (booking, check-in, queue), clinical (scribe, Rx, lab), patient
          ├─ services/   scribe (LLM), slots, reminders (.ics), auth (scrypt + JWT), time (IST)
          └─ db/         schema.sql (PostgreSQL), applied idempotently on boot + demo seed
PostgreSQL (Neon free tier)
```

- **Concurrency:** a partial unique index allows one live booking per slot, so two people can never get the same token. The loser gets a clear "slot just taken" message.
- **Tokens without counters:** token number = position of the slot in the OPD session, so it is stable and needs no shared counter.
- **Access control:** roles (patient, reception, doctor, pharmacy, lab). A doctor can open a record only for patients booked with them, and every record view is written to an audit log. Report files are served only to the patient, their doctor or the lab.
- **Time zone:** all scheduling runs on IST regardless of where the server is hosted.
- **Kiosk endpoint** is rate-limited so check-in codes cannot be guessed.

## Run locally

Needs Node 20+ and PostgreSQL.

```sh
createdb hms

cd apps/api
cp .env.example .env          # set JWT_SECRET (32+ chars) and GROQ_API_KEY
npm install
npm run dev                   # creates tables and demo data on first boot → http://localhost:4000

cd ../web
cp .env.example .env.local
npm install
npm run dev                   # → http://localhost:3000
```

Tests: `cd apps/api && npm test` (slots, IST dates, dose times, reminders/.ics, scribe validation and hallucination guard, Razorpay signature check).

## Demo logins

Password for all: `demo1234`

| Role | Mobile |
|---|---|
| Patient (has a past visit) | 9000000100 |
| Doctor, General Medicine (OPD 08:00–22:00) | 9000000010 |
| Reception | 9000000001 |
| Pharmacy | 9000000002 |
| Lab | 9000000003 |

## Deploy for free

1. **Database:** create a free Postgres on [Neon](https://neon.tech) and copy the connection string.
2. **API on Render:** New → Blueprint → this repo (uses `render.yaml`). Set `DATABASE_URL`, `GROQ_API_KEY`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` (test mode keys are free) and `CORS_ORIGIN` (your Pages URL). Tables and demo data are created on first boot. The free plan sleeps after 15 minutes idle; the first request then takes about a minute.
3. **Frontend on Cloudflare:** `cd apps/web && NEXT_PUBLIC_API_URL=<your Render URL> npm run build && npx wrangler deploy` (static assets on Workers, custom domain from `wrangler.jsonc`).

Whisper runs in the browser, so it costs nothing on the server and fits Render's 512 MB free plan.

## Roadmap

- SMS / WhatsApp reminders through an outbox worker
- Razorpay webhook (`payment.captured`) so a payment counts even if the tab closes before the callback
- Refunds on cancellation
- ABDM: ABHA ID linking and sharing records with other hospitals
- In-patient admissions, beds and discharge summaries
- Pharmacy stock and expiry tracking
