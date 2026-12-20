begin;
create table if not exists public.guitaid_roster (
 teacher_id uuid references auth.users(id) on delete cascade,
 student_id uuid references auth.users(id) on delete cascade,
 primary key (teacher_id, student_id), check (teacher_id <> student_id)
);
alter table public.guitaid_roster enable row level security;
revoke all on public.guitaid_roster from public, anon, authenticated;
create or replace function public.guitaid_class()
returns table(student_id uuid, nickname text, level_name text, goal text, records jsonb)
language sql stable security definer set search_path = '' as $$
 select r.student_id, s.nickname, s.learning_data #>> '{student,level}',
 s.learning_data #>> '{student,goal}',
 coalesce((select jsonb_agg(jsonb_build_object(
 'kind',e->>'kind','time',e->'time','low',e->'low','high',e->'high',
 'target',e->'target','error',e->'error','activeSeconds',e->'activeSeconds',
 'title',left(e->>'title',100),'feeling',e->>'feeling','chord',e->>'chord',
 'outcome',e->>'outcome','questions',e->'questions','id',e->>'id',
 'startedAt',e->'startedAt','activities',e->'activities','trials',e->'trials',
 'adjustments',e->'adjustments','status',e->>'status') order by n)
 from jsonb_array_elements(case when jsonb_typeof(s.learning_data->'history')='array'
 then s.learning_data->'history' else '[]'::jsonb end) with ordinality as h(e,n)
 where e->>'kind' in ('pitch','range','chord','lesson','session','trial')
 and (e->>'source') is distinct from 'sample'),'[]'::jsonb)
 from public.guitaid_roster r left join public.student_learning s on s.user_id=r.student_id
 where r.teacher_id=auth.uid() order by r.student_id;
$$;
revoke all on function public.guitaid_class() from public,anon;
grant execute on function public.guitaid_class() to authenticated;
commit;
