create schema if not exists phonepadel;
revoke all on schema phonepadel from public;
create table if not exists phonepadel.players (
  id uuid primary key, name text not null unique, salt text not null, digest text not null,
  joined timestamptz not null default now()
);
create table if not exists phonepadel.sessions (
  token text primary key, player uuid not null references phonepadel.players on delete cascade,
  expires timestamptz not null default now() + interval '30 days'
);
create table if not exists phonepadel.matches (
  id uuid primary key, host uuid not null references phonepadel.players,
  guest uuid references phonepadel.players, setup jsonb not null,
  started timestamptz not null default now(), finished timestamptz,
  p1 integer, p2 integer, xp1 integer, xp2 integer, stats jsonb,
  check (guest is null or guest <> host)
);
create index if not exists matches_host on phonepadel.matches(host,finished desc);
create index if not exists matches_guest on phonepadel.matches(guest,finished desc);
create or replace view phonepadel.results as
 select id, host as player, guest as rival, setup, finished, p1 as mine, p2 as theirs,
 xp1 as xp, stats, false as flipped from phonepadel.matches where finished is not null
 union all
 select id, guest, host, setup, finished, p2, p1, xp2, stats, true from phonepadel.matches
 where finished is not null and guest is not null;
alter table phonepadel.players add column if not exists gear jsonb;

create table if not exists phonepadel.friends (
  sender uuid not null references phonepadel.players on delete cascade,
  recipient uuid not null references phonepadel.players on delete cascade,
  accepted boolean not null default false,
  requested timestamptz not null default now(),
  check (sender <> recipient),
  primary key (sender,recipient)
);
create unique index if not exists friends_pair on phonepadel.friends
  (least(sender,recipient),greatest(sender,recipient));
create index if not exists friends_inbox on phonepadel.friends(recipient);

-- A single guarded player update debits and unlocks together. Historical
-- purchases keep their original cost even if shop prices change.
alter table phonepadel.players add column if not exists owned text[] not null default '{}';
alter table phonepadel.players add column if not exists spent integer not null default 0 check (spent>=0);
