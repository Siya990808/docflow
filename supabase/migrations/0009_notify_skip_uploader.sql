-- Stage notifications: never tell the uploader to approve their own document
-- (they are not allowed to). Earlier approvers were already skipped.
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
    and p.id <> d.uploaded_by
    and not exists (
      select 1 from public.approvals a
      where a.document_id = d.id and a.cycle = d.cycle and a.approver_id = p.id
    );
end $$;
