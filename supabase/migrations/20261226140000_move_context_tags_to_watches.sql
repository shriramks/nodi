begin;

-- Editing watch details must not recompute show status (it un-archived stopped shows).
drop trigger if exists sync_show_completion_state_after_watch_activity_change
  on public.media_watch_activity;
create trigger sync_show_completion_state_after_watch_activity_change
after insert or delete or update of watched_at, episode_id, media_id, user_id
on public.media_watch_activity
for each row execute function public.sync_show_completion_state();

-- Copy of every tag link before anything is removed. Not in the API-exposed schema.
create schema if not exists backup;
create table backup.media_tags_before_watch_context as
select umt.*, t.name as tag_name
from public.user_media_tags umt
join public.tags t on t.id = umt.tag_id;

create temporary table tag_links on commit drop as
select umt.user_id, umt.media_id, umt.tag_id, t.normalized_name as name
from public.user_media_tags umt
join public.tags t on t.id = umt.tag_id;

update public.media_watch_activity a
set with_companion = true
from tag_links l
where l.name = 'amele' and l.user_id = a.user_id and l.media_id = a.media_id;

-- Theatre, then Flight: the title's first watch only.
update public.media_watch_activity
set place = 'theatre'
where place is null and id in (
  select distinct on (a.user_id, a.media_id) a.id
  from public.media_watch_activity a
  join tag_links l on l.user_id = a.user_id and l.media_id = a.media_id and l.name = 'theatre'
  order by a.user_id, a.media_id, a.watched_at, a.id
);

update public.media_watch_activity
set place = 'flight'
where place is null and id in (
  select distinct on (a.user_id, a.media_id) a.id
  from public.media_watch_activity a
  join tag_links l on l.user_id = a.user_id and l.media_id = a.media_id and l.name = 'flight'
  order by a.user_id, a.media_id, a.watched_at, a.id
);

-- Home: every watch still without a place.
update public.media_watch_activity a
set place = 'home'
from tag_links l
where a.place is null
  and l.name in ('home', 'prime video', 'netflix', 'jiohotstar', 'stremio', 'sonyliv')
  and l.user_id = a.user_id and l.media_id = a.media_id;

-- television-time-archive: unfinished shows move to Archive (stopped).
update public.user_media um
set status = 'stopped', completion_mode = null, completed_at = null
from tag_links l, public.media_items m
where l.name = 'television-time-archive'
  and l.user_id = um.user_id and l.media_id = um.media_id
  and m.id = um.media_id and m.type = 'show'
  and um.status <> 'done';

-- Companion and place links go only where a watch now holds the information.
delete from public.user_media_tags umt
using tag_links l
where l.user_id = umt.user_id and l.media_id = umt.media_id and l.tag_id = umt.tag_id
  and (
    l.name in ('kibu', 'ghibli', 'television-time-archive')
    or (
      l.name in ('amele', 'theatre', 'flight', 'home', 'prime video', 'netflix', 'jiohotstar',
        'stremio', 'sonyliv')
      and exists (
        select 1 from public.media_watch_activity a
        where a.user_id = l.user_id and a.media_id = l.media_id
      )
    )
  );

delete from public.tags t
where t.normalized_name in ('amele', 'theatre', 'flight', 'home', 'prime video', 'netflix',
    'jiohotstar', 'stremio', 'sonyliv', 'kibu', 'ghibli', 'television-time-archive')
  and not exists (select 1 from public.user_media_tags umt where umt.tag_id = t.id);

commit;
