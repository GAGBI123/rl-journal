-- Checks leaderboard.sql on a plain Postgres (GitHub Actions), with stand-ins for what Supabase provides.
\set ON_ERROR_STOP on
create role anon; create role authenticated;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
insert into auth.users values ('00000000-0000-0000-0000-000000000001', 'a@test'), ('00000000-0000-0000-0000-000000000002', 'b@test');
\ir leaderboard.sql
\ir leaderboard.sql

create function public.must_fail(q text, want text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if sqlerrm not like '%' || want || '%' then raise exception 'wrong error for %: %', q, sqlerrm; end if;
    return;
  end;
  raise exception 'should have failed: %', q;
end $$;

set role authenticated;
select must_fail($$select lb_join('x')$$, 'NOT_SIGNED_IN');
set test.uid = '00000000-0000-0000-0000-000000000001';
select must_fail($$select * from lb_players$$, 'permission denied');
select must_fail($$select * from lb_days$$, 'permission denied');
select must_fail($$select lb_send(1, '[]')$$, 'NOT_JOINED');
select must_fail($$select lb_join('   ')$$, 'NAME_EMPTY');
do $$ begin assert lb_join(E'  Asc\u200Bènd!\n ') = 'Ascènd!'; end $$;
-- Sent twice: counted once. The second day is absurd (cut down), the third impossible (skipped).
select lb_send(9, '[{"date":"2026-12-01","minutes":125,"games":10,"wins":6,"losses":4}]');
select lb_send(99, '[{"date":"2026-12-01","minutes":125,"games":10,"wins":6,"losses":4},{"date":"2026-11-30","minutes":99999,"games":9999,"wins":9999,"losses":9999},{"date":"1999-01-01","minutes":60}]');

set test.uid = '00000000-0000-0000-0000-000000000002';
select must_fail($$select lb_join('ASCÈND!')$$, 'NAME_TAKEN');
select lb_join('Sam');
select lb_send(3, '[{"date":"2026-12-01","minutes":59,"games":1,"wins":0,"losses":1}]');
do $$
declare r record;
begin
  select * into r from lb_board() where name = 'Ascènd!';
  assert r.level = 10 and r.hours = 18 and r.games = 160 and r.wins = 156 and r.losses = 4 and not r.me, r::text;
  select * into r from lb_board('2026-12-01') where name = 'Ascènd!';
  assert r.hours = 2 and r.games = 10, r::text;
  select * into r from lb_board('2026-12-01') where me;
  assert r.name = 'Sam' and r.hours = 0 and r.losses = 1, r::text;
  assert (select count(*) from lb_board('2999-01-01')) = 1;
  assert (select level is null from lb_board('2999-01-01'));
end $$;
-- A day that became empty is removed.
select lb_send(3, '[{"date":"2026-12-01","minutes":0,"games":0}]');
reset role;
do $$ begin assert (select count(*) from lb_days where player_id = '00000000-0000-0000-0000-000000000002') = 0; end $$;
update lb_players set hidden = true where name = 'Ascènd!';
set role authenticated;
do $$ begin assert (select count(*) from lb_board()) = 1; end $$;
set test.uid = '00000000-0000-0000-0000-000000000001';
do $$ begin assert (select count(*) from lb_board()) = 1; end $$;
select lb_leave();
reset role;
do $$ begin
  assert (select count(*) from lb_players) = 1 and (select count(*) from lb_days) = 0 and (select count(*) from auth.users) = 1;
end $$;
set role anon;
select must_fail($$select * from lb_board()$$, 'permission denied');
\echo LEADERBOARD_SQL_OK
