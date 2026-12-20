begin;
create table if not exists public.guitaid_teachers (
 user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.guitaid_teachers enable row level security;
revoke all on public.guitaid_teachers from public, anon, authenticated;
create or replace function public.guitaid_is_teacher() returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.guitaid_teachers where user_id=auth.uid())
 or exists(select 1 from public.guitaid_roster where teacher_id=auth.uid());
$$;
revoke all on function public.guitaid_is_teacher() from public, anon;
grant execute on function public.guitaid_is_teacher() to authenticated;
commit;
