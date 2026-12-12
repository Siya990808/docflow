-- Rejection notification: drop a trailing full stop from the reason so the message
-- does not read "...resubmit.. Correct it and resubmit."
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
  if d.uploaded_by = auth.uid() then
    raise exception 'Separation of duties: you cannot decide on a document you uploaded';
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
      coalesce(d.invoice_number, 'Your document'), public.stage_label(d.current_stage), rtrim(trim(p_reason), '.')));
end $$;
