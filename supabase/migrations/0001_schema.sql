-- DocFlow schema: roles, documents, approvals, audit trail, notifications.
-- All workflow state changes happen through SECURITY DEFINER functions that
-- check the caller's role on the server; clients cannot write status columns.

create type public.app_role as enum ('admin', 'reviewer', 'manager', 'finance', 'viewer');
create type public.doc_type as enum ('invoice', 'credit_note');
create type public.doc_status as enum ('draft', 'pending', 'approved', 'rejected');

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null default '',
  role public.app_role not null default 'viewer',
  created_at timestamptz not null default now()
);

-- Role of the current user (used in RLS and functions).
create or replace function public.current_role_name()
returns public.app_role
language sql stable security definer set search_path = public
as $$ select role from public.profiles where id = auth.uid() $$;

-- New auth users get a viewer profile; admins promote them.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    'viewer'
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- --------------------------------------------------------------- documents
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  doc_type public.doc_type not null default 'invoice',
  status public.doc_status not null default 'draft',
  current_stage smallint not null default 0 check (current_stage between 0 and 3),
  cycle integer not null default 0,

  vendor text,
  invoice_number text,
  invoice_date date,
  currency text not null default 'ZAR',
  -- Signed amounts: credit notes are always stored negative (see trigger).
  total_amount numeric(14, 2),
  vat_amount numeric(14, 2),

  invoice_number_norm text generated always as
    (lower(regexp_replace(coalesce(invoice_number, ''), '[^a-zA-Z0-9]', '', 'g'))) stored,
  vendor_norm text generated always as
    (lower(regexp_replace(coalesce(vendor, ''), '[^a-zA-Z0-9]', '', 'g'))) stored,

  file_path text not null,
  file_name text not null,
  file_mime text not null,
  file_size integer not null,
  file_hash text not null,

  ai_extracted jsonb,
  ai_confidence numeric(4, 3),
  possible_duplicate boolean not null default false,
  rejection_reason text,

  uploaded_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  submitted_at timestamptz,
  decided_at timestamptz
);

create index documents_status_idx on public.documents (status, current_stage);
create index documents_invoice_norm_idx on public.documents (invoice_number_norm);
create index documents_vendor_amount_idx on public.documents (vendor_norm, total_amount);
create index documents_hash_idx on public.documents (file_hash);
create index documents_date_idx on public.documents (invoice_date);

-- Credit notes reduce totals: force negative amounts; invoices positive.
create or replace function public.normalise_amount_sign()
returns trigger language plpgsql as $$
begin
  if new.doc_type = 'credit_note' then
    new.total_amount := -abs(new.total_amount);
    new.vat_amount := -abs(new.vat_amount);
  else
    new.total_amount := abs(new.total_amount);
    new.vat_amount := abs(new.vat_amount);
  end if;
  new.updated_at := now();
  return new;
end $$;

create trigger documents_amount_sign
  before insert or update on public.documents
  for each row execute function public.normalise_amount_sign();

-- --------------------------------------------------------------- approvals
create table public.approvals (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.documents (id) on delete cascade,
  cycle integer not null,
  stage smallint not null check (stage between 1 and 3),
  approver_id uuid not null references public.profiles (id),
  decision text not null check (decision in ('approved', 'rejected')),
  comment text,
  created_at timestamptz not null default now()
);
create index approvals_doc_idx on public.approvals (document_id, cycle);

-- ------------------------------------------------------------- audit trail
create table public.audit_log (
  id bigint generated always as identity primary key,
  document_id uuid references public.documents (id) on delete set null,
  actor_id uuid references public.profiles (id),
  action text not null,
  from_status public.doc_status,
  to_status public.doc_status,
  stage smallint,
  comment text,
  details jsonb,
  created_at timestamptz not null default now()
);
create index audit_doc_idx on public.audit_log (document_id, created_at);

-- ----------------------------------------------------------- notifications
create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  document_id uuid references public.documents (id) on delete cascade,
  message text not null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, read_at);
