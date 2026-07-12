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
