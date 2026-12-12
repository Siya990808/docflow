-- Audit trail: record edited amounts with the sign they are stored with
-- (credit notes negative), not as typed, so the log reads e.g. -180 -> -18.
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
  if abs(d.total_amount) is distinct from abs(p_total) then changes := changes || jsonb_build_object('total_amount', jsonb_build_array(d.total_amount, case when p_doc_type = 'credit_note' then -abs(p_total) else abs(p_total) end)); end if;
  if abs(d.vat_amount) is distinct from abs(p_vat) then changes := changes || jsonb_build_object('vat_amount', jsonb_build_array(d.vat_amount, case when p_doc_type = 'credit_note' then -abs(p_vat) else abs(p_vat) end)); end if;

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
