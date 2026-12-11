-- Fix: workflow functions pass integer literals (e.g. stage 1, 3) to
-- log_audit, which declared p_stage as smallint. Postgres does not
-- implicitly narrow integer -> smallint when resolving functions, so
-- submit/final-approval failed. Accept integer instead.
drop function public.log_audit(uuid, text, public.doc_status, public.doc_status, smallint, text, jsonb);

create function public.log_audit(
  p_doc uuid, p_action text, p_from public.doc_status, p_to public.doc_status,
  p_stage integer, p_comment text, p_details jsonb default null)
returns void language sql security definer set search_path = public as $$
  insert into public.audit_log (document_id, actor_id, action, from_status, to_status, stage, comment, details)
  values (p_doc, auth.uid(), p_action, p_from, p_to, p_stage, p_comment, p_details);
$$;

revoke execute on function public.log_audit(uuid, text, public.doc_status, public.doc_status, integer, text, jsonb)
  from public, anon, authenticated;
