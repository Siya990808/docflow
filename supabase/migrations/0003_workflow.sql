-- Workflow, duplicate detection, audit and notifications.
-- Every function checks auth.uid() and the caller's role in the database,
-- so the rules hold no matter which client calls them.

-- Which roles may act on each approval stage.
create or replace function public.stage_roles(p_stage smallint)
returns public.app_role[] language sql immutable as $$
  select case p_stage
    when 1 then array['reviewer', 'admin']::public.app_role[]
    when 2 then array['manager', 'admin']::public.app_role[]
    when 3 then array['finance', 'admin']::public.app_role[]
    else array[]::public.app_role[]
  end
$$;

create or replace function public.stage_label(p_stage smallint)
returns text language sql immutable as $$
  select case p_stage
    when 1 then 'Approval 1 (Reviewer)'
    when 2 then 'Approval 2 (Manager)'
    when 3 then 'Approval 3 (Finance / Admin)'
    else 'n/a'
  end
$$;

-- Notify everyone who can act on the document's current stage,
-- skipping users who already approved this cycle (separation of duties).
create or replace function public.notify_stage(p_doc uuid)
returns void language plpgsql security definer set search_path = public as $$
declare d public.documents;
begin
  select * into d from public.documents where id = p_doc;
  insert into public.notifications (user_id, document_id, message)
  select p.id, d.id,
    format('%s %s from %s is waiting for your %s.',
      case d.doc_type when 'credit_note' then 'Credit note' else 'Invoice' end,
      coalesce(d.invoice_number, '(no number)'),
      coalesce(d.vendor, 'unknown vendor'),
      public.stage_label(d.current_stage))
  from public.profiles p
  where p.role = any (public.stage_roles(d.current_stage))
    and not exists (
      select 1 from public.approvals a
      where a.document_id = d.id and a.cycle = d.cycle and a.approver_id = p.id
    );
end $$;

create or replace function public.log_audit(
  p_doc uuid, p_action text, p_from public.doc_status, p_to public.doc_status,
  p_stage smallint, p_comment text, p_details jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (document_id, actor_id, action, from_status, to_status, stage, comment, details)
  values (p_doc, auth.uid(), p_action, p_from, p_to, p_stage, p_comment, p_details);
$$;

-- ------------------------------------------------------ duplicate detection
-- invoice_number: normalised (case, spaces, dashes and other punctuation ignored)
-- file: SHA-256 of the uploaded bytes
-- vendor + amount: secondary "possible duplicate" signal
create or replace function public.find_duplicates(p_doc uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d public.documents; result jsonb;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select * into d from public.documents where id = p_doc;
  if not found then raise exception 'Document not found'; end if;

  select jsonb_build_object(
    'invoice_number', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'invoice_number', o.invoice_number,
        'vendor', o.vendor, 'status', o.status, 'total_amount', o.total_amount))
      from public.documents o
      where o.id <> d.id and d.invoice_number_norm <> ''
        and o.invoice_number_norm = d.invoice_number_norm
        and o.doc_type = d.doc_type
        and o.status <> 'draft'), '[]'::jsonb),
    'file', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'file_name', o.file_name, 'status', o.status))
      from public.documents o
      where o.id <> d.id and o.file_hash = d.file_hash), '[]'::jsonb),
    'vendor_amount', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'invoice_number', o.invoice_number,
        'vendor', o.vendor, 'status', o.status, 'total_amount', o.total_amount))
      from public.documents o
      where o.id <> d.id and d.vendor_norm <> '' and d.total_amount is not null
        and o.vendor_norm = d.vendor_norm
        and o.total_amount = d.total_amount
        and o.status <> 'draft'), '[]'::jsonb)
  ) into result;
  return result;
end $$;

-- Live check used by the review form before a document is saved.
create or replace function public.check_invoice_number(p_number text, p_doc_type public.doc_type, p_exclude uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'invoice_number', o.invoice_number,
      'vendor', o.vendor, 'status', o.status)), '[]'::jsonb)
  from public.documents o
  where auth.uid() is not null
    and o.id is distinct from p_exclude
    and o.doc_type = p_doc_type
    and o.status <> 'draft'
    and lower(regexp_replace(coalesce(p_number, ''), '[^a-zA-Z0-9]', '', 'g')) <> ''
    and o.invoice_number_norm = lower(regexp_replace(p_number, '[^a-zA-Z0-9]', '', 'g'));
$$;

-- ----------------------------------------------------- edit extracted fields
create or replace function public.save_document_fields(
  p_doc uuid, p_doc_type public.doc_type, p_vendor text, p_invoice_number text,
  p_invoice_date date, p_currency text, p_total numeric, p_vat numeric)
returns void language plpgsql security definer set search_path = public as $$
declare d public.documents; changes jsonb := '{}'::jsonb;
begin
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found'; end if;
  if d.uploaded_by <> auth.uid() then
    raise exception 'Only the uploader can edit this document';
  end if;
  if d.status not in ('draft', 'rejected') then
    raise exception 'Only draft or rejected documents can be edited';
  end if;
  if p_total is not null and p_vat is not null and abs(p_vat) > abs(p_total) then
    raise exception 'VAT cannot be larger than the total amount';
  end if;

  if d.doc_type is distinct from p_doc_type then changes := changes || jsonb_build_object('doc_type', jsonb_build_array(d.doc_type, p_doc_type)); end if;
  if d.vendor is distinct from p_vendor then changes := changes || jsonb_build_object('vendor', jsonb_build_array(d.vendor, p_vendor)); end if;
  if d.invoice_number is distinct from p_invoice_number then changes := changes || jsonb_build_object('invoice_number', jsonb_build_array(d.invoice_number, p_invoice_number)); end if;
  if d.invoice_date is distinct from p_invoice_date then changes := changes || jsonb_build_object('invoice_date', jsonb_build_array(d.invoice_date, p_invoice_date)); end if;
  if d.currency is distinct from p_currency then changes := changes || jsonb_build_object('currency', jsonb_build_array(d.currency, p_currency)); end if;
  if abs(d.total_amount) is distinct from abs(p_total) then changes := changes || jsonb_build_object('total_amount', jsonb_build_array(d.total_amount, p_total)); end if;
  if abs(d.vat_amount) is distinct from abs(p_vat) then changes := changes || jsonb_build_object('vat_amount', jsonb_build_array(d.vat_amount, p_vat)); end if;

  update public.documents set
    doc_type = p_doc_type,
    vendor = nullif(trim(p_vendor), ''),
    invoice_number = nullif(trim(p_invoice_number), ''),
    invoice_date = p_invoice_date,
    currency = upper(coalesce(nullif(trim(p_currency), ''), 'ZAR')),
    total_amount = p_total,
    vat_amount = p_vat
  where id = p_doc;

  if changes <> '{}'::jsonb then
    perform public.log_audit(p_doc, 'fields_edited', d.status, d.status, null, null, changes);
  end if;
end $$;

-- ------------------------------------------------------------------ submit
create or replace function public.submit_document(p_doc uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare d public.documents; dup jsonb; is_resubmit boolean;
begin
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found'; end if;
  if d.uploaded_by <> auth.uid() then
    raise exception 'Only the uploader can submit this document';
  end if;
  if d.status not in ('draft', 'rejected') then
    raise exception 'Document is already %', d.status;
  end if;
  if d.vendor is null or d.invoice_number is null or d.invoice_date is null
     or d.total_amount is null or d.vat_amount is null then
    raise exception 'Vendor, invoice number, date, amount and VAT are all required';
  end if;

  dup := public.find_duplicates(p_doc);
  if jsonb_array_length(dup -> 'invoice_number') > 0 then
    raise exception 'Duplicate: % number % already exists (%).',
      case d.doc_type when 'credit_note' then 'credit note' else 'invoice' end,
      d.invoice_number, dup -> 'invoice_number' -> 0 ->> 'status';
  end if;
  if jsonb_array_length(dup -> 'file') > 0 then
    raise exception 'Duplicate: this exact file has already been uploaded.';
  end if;

  is_resubmit := d.status = 'rejected';
  update public.documents set
    status = 'pending', current_stage = 1, cycle = d.cycle + 1,
    submitted_at = now(), decided_at = null, rejection_reason = null,
    possible_duplicate = jsonb_array_length(dup -> 'vendor_amount') > 0
  where id = p_doc;

  perform public.log_audit(p_doc, case when is_resubmit then 'resubmitted' else 'submitted' end,
    d.status, 'pending', 1, null,
    case when jsonb_array_length(dup -> 'vendor_amount') > 0
      then jsonb_build_object('possible_duplicates', dup -> 'vendor_amount') end);
  perform public.notify_stage(p_doc);
  return dup;
end $$;

-- ----------------------------------------------------------------- approve
create or replace function public.approve_document(p_doc uuid, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare d public.documents; my_role public.app_role; next_stage smallint;
begin
  my_role := public.current_role_name();
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found'; end if;
  if d.status <> 'pending' then raise exception 'Document is not pending approval'; end if;
  if my_role is null or not (my_role = any (public.stage_roles(d.current_stage))) then
    raise exception 'Your role (%) cannot act on %', coalesce(my_role::text, 'none'), public.stage_label(d.current_stage);
  end if;
  if exists (select 1 from public.approvals
             where document_id = p_doc and cycle = d.cycle and approver_id = auth.uid()) then
    raise exception 'Separation of duties: you have already approved a stage of this document';
  end if;

  insert into public.approvals (document_id, cycle, stage, approver_id, decision, comment)
  values (p_doc, d.cycle, d.current_stage, auth.uid(), 'approved', nullif(trim(p_comment), ''));

  if d.current_stage < 3 then
    next_stage := d.current_stage + 1;
    update public.documents set current_stage = next_stage where id = p_doc;
    perform public.log_audit(p_doc, 'approved', 'pending', 'pending', d.current_stage, nullif(trim(p_comment), ''));
    perform public.notify_stage(p_doc);
  else
    update public.documents set status = 'approved', decided_at = now() where id = p_doc;
    perform public.log_audit(p_doc, 'final_approval', 'pending', 'approved', 3, nullif(trim(p_comment), ''));
    insert into public.notifications (user_id, document_id, message)
    values (d.uploaded_by, p_doc, format('%s was fully approved.', coalesce(d.invoice_number, 'Your document')));
  end if;
end $$;

-- ------------------------------------------------------------------ reject
create or replace function public.reject_document(p_doc uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare d public.documents; my_role public.app_role;
begin
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'A rejection reason is required';
  end if;
  my_role := public.current_role_name();
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found'; end if;
  if d.status <> 'pending' then raise exception 'Document is not pending approval'; end if;
  if my_role is null or not (my_role = any (public.stage_roles(d.current_stage))) then
    raise exception 'Your role (%) cannot act on %', coalesce(my_role::text, 'none'), public.stage_label(d.current_stage);
  end if;
  if exists (select 1 from public.approvals
             where document_id = p_doc and cycle = d.cycle and approver_id = auth.uid()) then
    raise exception 'Separation of duties: you have already approved a stage of this document';
  end if;

  insert into public.approvals (document_id, cycle, stage, approver_id, decision, comment)
  values (p_doc, d.cycle, d.current_stage, auth.uid(), 'rejected', trim(p_reason));
  update public.documents set status = 'rejected', rejection_reason = trim(p_reason), decided_at = now()
  where id = p_doc;
  perform public.log_audit(p_doc, 'rejected', 'pending', 'rejected', d.current_stage, trim(p_reason));
  insert into public.notifications (user_id, document_id, message)
  values (d.uploaded_by, p_doc,
    format('%s was rejected at %s: %s. Correct it and resubmit.',
      coalesce(d.invoice_number, 'Your document'), public.stage_label(d.current_stage), trim(p_reason)));
end $$;

-- ------------------------------------------------------------ delete draft
create or replace function public.delete_draft(p_doc uuid)
returns text language plpgsql security definer set search_path = public as $$
declare d public.documents;
begin
  select * into d from public.documents where id = p_doc for update;
  if not found then raise exception 'Document not found'; end if;
  if d.uploaded_by <> auth.uid() then raise exception 'Only the uploader can delete this draft'; end if;
  if d.status <> 'draft' then raise exception 'Only drafts can be deleted'; end if;
  perform public.log_audit(p_doc, 'draft_deleted', 'draft', null, null, null,
    jsonb_build_object('file_name', d.file_name, 'invoice_number', d.invoice_number));
  delete from public.documents where id = p_doc;
  return d.file_path;
end $$;

-- -------------------------------------------------------- admin: set role
create or replace function public.set_user_role(p_user uuid, p_role public.app_role)
returns void language plpgsql security definer set search_path = public as $$
declare old_role public.app_role;
begin
  if public.current_role_name() is distinct from 'admin' then
    raise exception 'Only admins can change roles';
  end if;
  if p_user = auth.uid() then raise exception 'You cannot change your own role'; end if;
  select role into old_role from public.profiles where id = p_user;
  update public.profiles set role = p_role where id = p_user;
  perform public.log_audit(null, 'role_changed', null, null, null, null,
    jsonb_build_object('user_id', p_user, 'from', old_role, 'to', p_role));
end $$;

-- Lock down execute rights: signed-in users only, never anon.
revoke execute on all functions in schema public from anon, public;
grant execute on function
  public.find_duplicates(uuid),
  public.check_invoice_number(text, public.doc_type, uuid),
  public.save_document_fields(uuid, public.doc_type, text, text, date, text, numeric, numeric),
  public.submit_document(uuid),
  public.approve_document(uuid, text),
  public.reject_document(uuid, text),
  public.delete_draft(uuid),
  public.set_user_role(uuid, public.app_role),
  public.current_role_name(),
  public.stage_roles(smallint),
  public.stage_label(smallint)
to authenticated;
revoke execute on function public.notify_stage(uuid) from authenticated;
revoke execute on function public.log_audit(uuid, text, public.doc_status, public.doc_status, smallint, text, jsonb) from authenticated;
