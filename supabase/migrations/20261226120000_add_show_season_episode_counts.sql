-- Episode totals per season, so Insights and Now Watching can judge season completion
-- without downloading every episode row.
create view public.show_season_episode_counts
with (security_invoker = true)
as
select show_id, season_number, count(*)::integer as episode_count
from public.episodes
group by show_id, season_number;

revoke all on public.show_season_episode_counts from anon, authenticated;
grant select on public.show_season_episode_counts to authenticated, service_role;
