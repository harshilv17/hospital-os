# Hospital OS: AI-Powered Hospital Management System

The operating system for a 10–50 bed private hospital in a tier-2/3 Indian town: OPD, pharmacy, beds and billing on one system, with the patient side on WhatsApp.

Shown on a fictional demo hospital (Sunrise Multispeciality Hospital, Rohtak). Not for real medical use.

## The idea

**Who it is for.** India has tens of thousands of small private hospitals and nursing homes: one owner (often a doctor), 3–15 consultants, a pharmacy counter, a small lab, 10–50 beds. Most run on paper registers and a billing program from the 2000s. Big HIS products are priced and built for corporate chains.

**The pain, by person.**

| Person | Today | What Hospital OS changes |
|---|---|---|
| Patient | Queues to register, waits blind, loses the slip, forgets the revisit | Token from home, live queue, prescription and reports as a WhatsApp link, reminder the day before the revisit |
| Doctor | Writes every prescription by hand, rewrites history every visit | Speaks; AI drafts the note, prescription and discharge summary; doctor signs |
| Pharmacist | Reads handwriting, tracks stock and expiry in a notebook | E-prescription arrives with quantities worked out; FEFO stock, GST bill in one click |
| Front desk | Registers, collects, answers "when is my turn?" all day | QR kiosk, TV screen, walk-ins in one form, bed board, final bill |
| Owner | Finds out the day's collection at night, if at all | Live revenue (OPD, pharmacy, IPD), footfall, no-shows, wait time per doctor, stock and expiry alerts |

**Why WhatsApp.** Patients in these towns use WhatsApp daily and do not install hospital apps or remember passwords. Every patient touchpoint (booking, prescription, report, follow-up, discharge) is a WhatsApp message with a signed, login-free link.

**The wedge.** OPD + pharmacy is where money and frustration meet every day, so that is what a hospital adopts first; beds and discharge come next. AI is used only where it removes real typing (the scribe and the discharge summary), and a doctor signs everything.

## What it does

| Who | What they get |
|---|---|
| **Patient** | Book an OPD token (department → doctor → day → slot), pay the fee online (Razorpay: UPI QR, UPI apps, cards), then get the check-in QR, live queue position, cancel, visit history with a plain-language summary (English or Hindi), prescriptions, lab reports, medicine and revisit reminders, one-tap export of all reminders to the phone calendar (.ics) |
| **Check-in kiosk** | Scan the booking QR (camera, `BarcodeDetector`) or type the 8-character code. Only paid tokens can check in. Replaces the registration counter |
| **TV queue screen** | "Now serving" and next tokens per doctor. Tokens only, never names |
| **Reception** | Today's tokens for every doctor with payment status, mark cash received, walk-in registration (next free slot, checked in at once), mark "didn't come" |
| **Doctor** | Today's queue, call next, the patient's past visits and reports, **AI scribe**: record → transcript → structured note → edit → sign |
| **Pharmacy** | Prescriptions appear the moment the doctor signs, matched to shelf stock with quantities worked out (1-0-1 × 5 days = 10). One click sells first-expiry-first-out across batches, prints a GST invoice and marks it dispensed. Counter sales, stock received, reorder and expiry alerts |
| **In-patient (IPD)** | Bed board by ward, admit from the desk, doctor's progress notes (typed or dictated), **AI discharge summary** drafted from the notes and signed by the doctor, charges, final bill that frees the bed |
| **Owner dashboard** | Today's collection by OPD / pharmacy / IPD, patients seen, no-shows, average wait (check-in to doctor) per doctor, bed occupancy, 30-day revenue chart, alerts (low stock, expiring batches, pending labs, failed messages) |
| **WhatsApp** | Booking confirmation, prescription link, lab report link, follow-up reminder, discharge summary link. Sent by the WhatsApp Cloud API when configured, otherwise the desk sends each from a prefilled wa.me link |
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

## AI discharge summary

The doctor writes short progress notes during the stay (or dictates them; Whisper runs in the browser as in OPD). At discharge, `services/scribe.ts` sends the admission reason and dated notes to the same LLM, gets a structured summary (diagnosis, presenting complaints, course in hospital, investigations, condition at discharge, discharge medicines, advice, review date) and flags any medicine the notes never mention. The doctor edits and signs. Reception cannot close the bill until the summary is signed, and the patient gets it on WhatsApp as soon as they are discharged.

## Pharmacy stock and billing

- Stock lives in batches (batch number, expiry, MRP per unit, quantity). A `check (qty >= 0)` makes overselling impossible even under concurrency, and billing locks the medicine's batches (`for update`) while it allocates.
- Sales take units from the soonest-expiring unexpired batches first (FEFO), splitting across batches when needed; each bill line records its batch and expiry.
- Indian MRP includes GST, so the invoice splits each line into taxable value and GST (shown as CGST + SGST). Set `HOSPITAL_GSTIN` to print it.

## WhatsApp

Every message is written to an `outbox` table **in the same transaction** as the event (signing, report upload, discharge), so a message exists only if the event happened, and a crash cannot lose one. A worker in the API sends pending messages through the WhatsApp Cloud API (`for update skip locked`, up to 5 attempts), and a sweep queues follow-up reminders for the next day, once per visit (`dedupe` key), skipping patients who already booked.

Links in messages are short HMAC-signed tokens (`/v/?t=v2.lx9k3.Ab…`, 30 days) that open one visit or one discharge summary, including report files, without signing in. They cannot be altered to open another patient's record.

Templates to register in Meta Business Manager (Utility, English), bodies in `services/whatsapp.ts`: `hos_booked`, `hos_visit`, `hos_report`, `hos_followup`, `hos_discharge`. Without `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_ID`, the front desk's WhatsApp page opens each message prefilled in WhatsApp, so it works from day one.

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
- **Access control:** roles (patient, reception, doctor, pharmacy, lab, owner). A doctor can open a record only for patients booked with them, and every record view is written to an audit log. Report files are served only to the patient, their doctor or the lab.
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

Tests: `cd apps/api && npm test` (slots, IST dates, dose times, reminders/.ics, scribe validation and hallucination guard, Razorpay signature check, GST split, course quantities, bed days, FEFO allocation, WhatsApp templates, share-link signing and expiry).

## Demo logins

Password for all: `demo1234`

| Role | Mobile |
|---|---|
| Patient (has a past visit) | 9000000100 |
| Doctor, General Medicine (OPD 08:00–22:00) | 9000000010 |
| Reception | 9000000001 |
| Pharmacy | 9000000002 |
| Lab | 9000000003 |
| Owner (dashboard) | 9000000004 |

A second patient, Sunita Devi, is admitted in General Ward G3 with three days of progress notes, ready for an AI discharge summary. The database also has 30 days of demo OPD, pharmacy and discharge history so the owner dashboard has a trend.

## Deploy for free

1. **Database:** create a free Postgres on [Neon](https://neon.tech) and copy the connection string.
2. **API on Render:** New → Blueprint → this repo (uses `render.yaml`). Set `DATABASE_URL`, `GROQ_API_KEY`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` (test mode keys are free), `CORS_ORIGIN` and `WEB_URL` (your frontend URL, used in WhatsApp links). Optional: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `HOSPITAL_GSTIN`. Tables and demo data are created on first boot. The free plan sleeps after 15 minutes idle; the first request then takes about a minute.
3. **Frontend on Cloudflare:** `cd apps/web && NEXT_PUBLIC_API_URL=<your Render URL> npm run build && npx wrangler deploy` (static assets on Workers, custom domain from `wrangler.jsonc`).

Whisper runs in the browser, so it costs nothing on the server and fits Render's 512 MB free plan.

## Roadmap

- Razorpay webhook (`payment.captured`) so a payment counts even if the tab closes before the callback; refunds on cancellation
- Book a token by chatting with the hospital's WhatsApp number (incoming webhook)
- Purchase orders and supplier returns for the pharmacy; GST returns export (GSTR-1)
- Nursing role: vitals chart and medication administration record for in-patients
- ABDM: ABHA ID linking and sharing records with other hospitals
- Multi-hospital setup (one deployment per hospital today)
