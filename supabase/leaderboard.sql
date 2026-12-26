-- The shared leaderboard's database (Supabase). Paste all of this into the project's SQL Editor and press Run.
-- Safe to run again: it never deletes scores.
--
-- Players can't touch the tables themselves, only call the lb_* functions below, and those only ever change the
-- signed-in player's own rows. Nobody can read another player's days: the board only gives whole-hour totals.
--
-- To hide a cheater or a bad name: Table Editor -> lb_players -> set `hidden` to true.

create table if not exists public.lb_players (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  level smallint not null default 1,
  hidden boolean not null default false,
  joined_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists lb_players_name on public.lb_players (lower(name));

create table if not exists public.lb_days (
  player_id uuid not null references public.lb_players (id) on delete cascade,
  date date not null,
  minutes integer not null,
  games integer not null,
  wins integer not null,
  losses integer not null,
  primary key (player_id, date)
);

alter table public.lb_players enable row level security;
alter table public.lb_days enable row level security;
revoke all on public.lb_players, public.lb_days from public, anon, authenticated;

-- Join, or change your name. Returns the name as saved.
create or replace function public.lb_join(p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  clean text := btrim(left(btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]', '', 'g')), 40));
begin
  if uid is null then raise exception 'NOT_SIGNED_IN'; end if;
  if clean = '' then raise exception 'NAME_EMPTY'; end if;
  insert into public.lb_players (id, name) values (uid, clean)
    on conflict (id) do update set name = excluded.name;
  return clean;
exception when unique_violation then
  raise exception 'NAME_TAKEN';
end $$;

-- Your rank and the totals of some days. A day sent again replaces what it had, so nothing counts twice.
-- Impossible numbers are cut down to a limit; days that can't exist are skipped.
create or replace function public.lb_send(p_level integer, p_days jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'NOT_SIGNED_IN'; end if;
  if jsonb_typeof(p_days) is distinct from 'array' or jsonb_array_length(p_days) > 400 then raise exception 'BAD_DAYS'; end if;
  update public.lb_players set level = greatest(1, least(10, coalesce(p_level, 1))), updated_at = now() where id = uid;
  if not found then raise exception 'NOT_JOINED'; end if;

  insert into public.lb_days (player_id, date, minutes, games, wins, losses)
  select uid, c.date, c.m, c.g, c.w, least(c.l, c.g - c.w)
  from (
    select distinct on (x.date) x.date,
      greatest(0, least(960, coalesce(x.minutes, 0)))::integer as m,
      greatest(0, least(150, coalesce(x.games, 0)))::integer as g,
      greatest(0, least(150, coalesce(x.games, 0), coalesce(x.wins, 0)))::integer as w,
      greatest(0, least(150, coalesce(x.losses, 0)))::integer as l
    from jsonb_to_recordset(p_days) as x (date date, minutes numeric, games numeric, wins numeric, losses numeric)
    where x.date between date '2015-07-07' and current_date + 1
    order by x.date
  ) c
  on conflict (player_id, date) do update
    set minutes = excluded.minutes, games = excluded.games, wins = excluded.wins, losses = excluded.losses;

  delete from public.lb_days d where d.player_id = uid and d.minutes = 0 and d.games = 0;
end $$;

-- The board since a date (null = all time). A rank from before that date isn't shown (level is null).
create or replace function public.lb_board(p_from date default null)
returns table (name text, level integer, hours integer, games integer, wins integer, losses integer, me boolean)
language sql stable security definer set search_path = '' as $$
  select p.name,
    case when p_from is null or p.updated_at >= p_from then p.level::integer end,
    floor(coalesce(sum(d.minutes), 0) / 60.0)::integer,
    coalesce(sum(d.games), 0)::integer,
    coalesce(sum(d.wins), 0)::integer,
    coalesce(sum(d.losses), 0)::integer,
    p.id = auth.uid()
  from public.lb_players p
  left join public.lb_days d on d.player_id = p.id and (p_from is null or d.date >= p_from)
  where auth.uid() is not null and (not p.hidden or p.id = auth.uid())
  group by p.id
  having count(d.date) > 0 or p.id = auth.uid()
  order by p.id = auth.uid() desc, coalesce(sum(d.minutes), 0) desc, p.name
  limit 500
$$;

-- Leave: deletes the player's scores and their sign-in (with the e-mail address Discord gave).
create or replace function public.lb_leave() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN'; end if;
  delete from auth.users where id = auth.uid();
end $$;

revoke all on function public.lb_join(text), public.lb_send(integer, jsonb), public.lb_board(date), public.lb_leave() from public, anon;
grant execute on function public.lb_join(text), public.lb_send(integer, jsonb), public.lb_board(date), public.lb_leave() to authenticated;
