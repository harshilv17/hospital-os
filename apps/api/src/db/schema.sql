-- HMS schema. Idempotent: safe to run on every deploy.

create table if not exists users (
  id            serial primary key,
  role          text not null check (role in ('patient','reception','doctor','pharmacy','lab')),
  name          text not null,
  phone         text not null unique,
  password_hash text not null default '',          -- '' = walk-in patient who has not registered yet
  age           int,
  gender        text,
  created_at    timestamptz not null default now()
);

create table if not exists departments (
  id   serial primary key,
  name text not null unique
);

create table if not exists doctors (
  id            serial primary key,
  user_id       int not null unique references users(id),
  department_id int not null references departments(id),
  qualification text not null,
  room          text not null,
  opd_start     time not null default '09:00',
  opd_end       time not null default '14:00',
  slot_minutes  int  not null default 10,
  fee           int  not null default 300
);

create table if not exists appointments (
  id            serial primary key,
  patient_id    int  not null references users(id),
  doctor_id     int  not null references doctors(id),
  day           date not null,
  slot          time not null,
  token         int  not null,
  status        text not null default 'booked'
                check (status in ('booked','checked_in','in_consult','completed','no_show','cancelled')),
  reason        text not null default '',
  checkin_code  text not null unique,
  checked_in_at timestamptz,
  created_at    timestamptz not null default now()
);
-- one live booking per slot; a cancelled slot can be booked again
create unique index if not exists appointments_live_slot
  on appointments (doctor_id, day, slot) where status <> 'cancelled';
create index if not exists appointments_patient on appointments (patient_id);

create table if not exists consultations (
  id              serial primary key,
  appointment_id  int  not null unique references appointments(id),
  transcript      text not null,
  note            jsonb not null,                  -- {subjective, objective, assessment, diagnosis, plan}
  patient_summary text not null,
  follow_up_date  date,
  signed_at       timestamptz not null default now(),
  dispensed_at    timestamptz
);

create table if not exists prescription_items (
  id              serial primary key,
  consultation_id int  not null references consultations(id) on delete cascade,
  medicine        text not null,
  dose            text not null,
  frequency       text not null,                   -- Indian OPD notation: morning-afternoon-night, e.g. 1-0-1
  timing          text not null default '',
  duration_days   int  not null
);

create table if not exists lab_orders (
  id              serial primary key,
  consultation_id int  not null references consultations(id) on delete cascade,
  test            text not null,
  status          text not null default 'ordered' check (status in ('ordered','reported')),
  report_name     text,
  report_mime     text,
  report_data     bytea,                           -- ponytail: reports live in Postgres (5 MB cap); move to object storage if volume grows
  reported_at     timestamptz
);

-- who opened which patient's record, and when
create table if not exists audit_log (
  id         serial primary key,
  actor_id   int  not null references users(id),
  action     text not null,
  patient_id int  references users(id),
  at         timestamptz not null default now()
);

-- Payments (added after first release; idempotent for existing databases)
alter table appointments add column if not exists paid_at           timestamptz;
alter table appointments add column if not exists payment_ref       text;   -- Razorpay payment id, or 'cash'
alter table appointments add column if not exists razorpay_order_id text;
alter table appointments add column if not exists called_at         timestamptz;   -- doctor called the patient in (wait time)

-- Owner role (hospital owner / administrator): idempotent constraint swap
alter table users drop constraint if exists users_role_check;
alter table users add constraint users_role_check
  check (role in ('patient','reception','doctor','pharmacy','lab','owner'));

-- Pharmacy stock -------------------------------------------------------------
create table if not exists medicines (
  id            serial primary key,
  name          text not null unique,              -- as it appears on the strip, e.g. 'Amlodipine 5 mg'
  gst_rate      int  not null default 12 check (gst_rate in (0, 5, 12, 18)),
  reorder_level int  not null default 30           -- units (tablets / bottles)
);

create table if not exists stock_batches (
  id          serial primary key,
  medicine_id int  not null references medicines(id),
  batch       text not null,
  expiry      date not null,
  mrp         numeric(10,2) not null check (mrp >= 0),  -- per unit, GST inclusive (Indian MRP)
  qty         int  not null check (qty >= 0),           -- the check makes overselling impossible
  received_at timestamptz not null default now(),
  unique (medicine_id, batch)
);

-- In-patient (IPD) -----------------------------------------------------------
create table if not exists wards (
  id         serial primary key,
  name       text not null unique,
  daily_rate int  not null                         -- bed charge per day, rupees
);

create table if not exists beds (
  id      serial primary key,
  ward_id int  not null references wards(id),
  label   text not null,
  unique (ward_id, label)
);

create table if not exists admissions (
  id                serial primary key,
  patient_id        int  not null references users(id),
  doctor_id         int  not null references doctors(id),
  bed_id            int  not null references beds(id),
  reason            text not null,
  admitted_at       timestamptz not null default now(),
  summary           jsonb,                         -- discharge summary, set when the doctor signs
  summary_signed_at timestamptz,
  discharged_at     timestamptz                    -- set when the final bill is paid; frees the bed
);
-- one patient per bed and one open admission per patient
create unique index if not exists admissions_live_bed on admissions (bed_id) where discharged_at is null;
create unique index if not exists admissions_live_patient on admissions (patient_id) where discharged_at is null;

create table if not exists admission_notes (
  id           serial primary key,
  admission_id int  not null references admissions(id),
  author_id    int  not null references users(id),
  text         text not null,
  at           timestamptz not null default now()
);

create table if not exists admission_charges (
  id           serial primary key,
  admission_id int  not null references admissions(id),
  description  text not null,
  amount       numeric(10,2) not null check (amount > 0),
  added_by     int  not null references users(id),
  at           timestamptz not null default now()
);

-- Bills (pharmacy counter and IPD final bill) --------------------------------
create table if not exists bills (
  id              serial primary key,
  kind            text not null check (kind in ('pharmacy','ipd')),
  patient_id      int  references users(id),
  patient_name    text not null default '',        -- counter sales may have no account
  consultation_id int  unique references consultations(id),
  admission_id    int  unique references admissions(id),
  total           numeric(10,2) not null,
  gst             numeric(10,2) not null default 0,
  paid_by         text not null check (paid_by in ('cash','upi','card')),
  created_by      int  not null references users(id),
  created_at      timestamptz not null default now()
);
create index if not exists bills_created on bills (created_at);

create table if not exists bill_items (
  id          serial primary key,
  bill_id     int  not null references bills(id) on delete cascade,
  description text not null,
  batch_id    int  references stock_batches(id),
  batch       text,
  expiry      date,
  qty         numeric(10,2) not null,
  rate        numeric(10,2) not null,
  gst_rate    int  not null default 0,
  amount      numeric(10,2) not null
);

-- WhatsApp outbox: messages are queued in the same transaction as the event,
-- then a worker sends them (or staff send them by hand from wa.me links).
create table if not exists outbox (
  id         serial primary key,
  phone      text not null,
  template   text not null,                        -- approved WhatsApp template name
  params     jsonb not null,                       -- template body parameters, in order
  body       text not null,                        -- the same message as plain text
  status     text not null default 'pending' check (status in ('pending','sent','failed')),
  attempts   int  not null default 0,
  error      text,
  dedupe     text unique,                          -- e.g. 'followup:42' so a sweep never sends twice
  created_at timestamptz not null default now(),
  sent_at    timestamptz
);
create index if not exists outbox_pending on outbox (id) where status = 'pending';
