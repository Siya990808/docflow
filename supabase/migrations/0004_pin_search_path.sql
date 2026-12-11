-- Pin search_path on helper functions (Supabase security advisor 0011).
alter function public.normalise_amount_sign() set search_path = public;
alter function public.stage_roles(smallint) set search_path = public;
alter function public.stage_label(smallint) set search_path = public;
