-- Row level security and privileges.
-- Reads are open to signed-in users (every role, including Viewer, may view).
-- Writes to documents/approvals/audit go only through SECURITY DEFINER
-- functions (0003_workflow.sql) or the server's service-role upload route.

alter table public.profiles enable row level security;
alter table public.documents enable row level security;
alter table public.approvals enable row level security;
alter table public.audit_log enable row level security;
alter table public.notifications enable row level security;

-- Strip default write privileges from client roles.
revoke all on public.profiles, public.documents, public.approvals,
  public.audit_log, public.notifications from anon, authenticated;

grant select on public.profiles, public.documents, public.approvals,
  public.audit_log to authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

create policy "profiles readable by signed-in users"
  on public.profiles for select to authenticated using (true);

create policy "documents readable by signed-in users"
  on public.documents for select to authenticated using (true);

create policy "approvals readable by signed-in users"
  on public.approvals for select to authenticated using (true);

create policy "audit readable by signed-in users"
  on public.audit_log for select to authenticated using (true);

create policy "own notifications readable"
  on public.notifications for select to authenticated
  using (user_id = auth.uid());

create policy "own notifications markable as read"
  on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Helper functions must not be callable by anonymous users.
revoke execute on function public.current_role_name() from anon, public;
grant execute on function public.current_role_name() to authenticated;
revoke execute on function public.handle_new_user() from anon, authenticated, public;

-- ------------------------------------------------------------------ storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documents', 'documents', false, 10485760,
  array['application/pdf', 'image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Uploaders (any role except Viewer) may put files only in their own folder.
create policy "uploaders write own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'documents'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.current_role_name() <> 'viewer'
  );

create policy "signed-in users read documents"
  on storage.objects for select to authenticated
  using (bucket_id = 'documents');
