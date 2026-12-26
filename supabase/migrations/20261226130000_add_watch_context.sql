-- Per-watch context: watched with the companion, and where.
alter table public.media_watch_activity
  add column with_companion boolean not null default false,
  add column place text null check (place in ('home', 'theatre', 'flight'));
