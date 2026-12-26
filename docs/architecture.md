# Nodi — Architecture

This document holds the technical architecture for Nodi. `docs/product.md` is the product document.
This file is for implementation boundaries, service responsibilities, API flow, and deployment shape.

## 1. High-Level Architecture

Nodi should use a simple three-layer model:

1. `Next.js` app on Vercel for UI, server routes, auth-aware actions, and cron-triggered jobs
2. `Supabase` for auth, Postgres storage, row-level security, and app-owned state
3. External movie providers:
   - `TMDB` for search and metadata
   - `Trakt` for watched/rating/watchlist sync and list imports as Nodi tags

Planned TV support should keep the same three-layer shape, but promote the domain from movies to
typed media. Movies and shows share library, wishlist, tag, rating, sync, and stats infrastructure;
episodes are TV-specific watch units loaded only when a show or episode screen needs them.

### System roles

**Client**
- renders PWA shell
- sends authenticated requests to app routes
- caches UI state and shell assets

**Next.js server routes**
- hide provider credentials
- normalize provider responses
- merge remote and local data
- perform write-safe server-side mutations

**Supabase**
- stores canonical app data
- enforces user-level access
- supports analytics queries and sync bookkeeping

**TMDB**
- title search
- movie details
- credits
- poster/backdrop metadata
- planned: TV search, show details, season details, episode details, and show-level TMDB rating/vote
  metadata

**Trakt**
- watch history sync
- watchlist sync
- ratings sync
- list imports into local tags
- show ratings, show watchlist, episode watch history, and show list imports as local tags

## Planned Library Architecture

### One app, typed media

Nodi should stay one app with typed media, not split into separate movie and TV apps. The user-facing
combined surfaces should be:

```text
/library?type=all|movie|show
/wishlist?type=all|movie|show
/insights?type=all|movie|show
```

Internally, shared behavior belongs in `media` modules while domain-specific detail screens remain
separate:

```text
components/media/   shared cards, grids, rating badges, tag controls
components/movie/   movie detail only
components/show/    show detail, episode list, episode detail
```

Avoid a single polymorphic detail component full of `type === "show"` branches. Reuse the small
shared pieces and keep movie/show detail flows explicit.

### Data ownership

Recommended target entities:

```text
media_items
  id
  type: movie | show
  tmdb_id / trakt_id / imdb_id
  title
  release_date / first_air_date
  release_year
  primary_genre
  original_language
  studio / network nullable
  season_count nullable
  episode_count nullable
  poster_path / backdrop_path
  runtime_minutes nullable
  tmdb_vote_average
  tmdb_vote_count

episodes
  id
  show_id -> media_items.id
  season_number
  episode_number
  title
  airdate
  runtime_minutes
  overview
  poster_path / still_path

user_media
  user_id
  media_id
  status: watching | watched | wishlist
  personal_rating
  watchlisted_at
  last_watched_at
  completed_at
  completion_mode: manual | auto_all_aired

watch_activity
  user_id
  media_id nullable
  episode_id nullable
  watched_at
  runtime_minutes_snapshot

user_media_tags
  user_id
  media_id
  tag_id
```

Movies log watch activity against `media_id`. TV logs watch activity against `episode_id`; the show
is derived from the episode row. This keeps episode counts and TV duration factual while preserving
show-level tags, ratings, and watched state.

### Show watched semantics

There are two separate facts:

```text
episode watched = factual episode watch log exists
show watched    = user_media.status is watched for the show
```

The app may automatically mark a show watched when all aired episodes are watched, but the user can
also manually mark a show watched with skipped episodes. Skipped episodes remain unwatched and do
not contribute to episode count or TV time watched.

### Stats analytics rows

Stats should consume normalized analytics rows, not full hydrated media objects:

```ts
type WatchAnalyticsRow = {
  type: "movie" | "show";
  mediaId: string;
  episodeId: string | null;
  watchedAt: string;
  runtimeMinutes: number;
  genre: string | null;
  language: string | null;
  releaseYear: number | null;
  personalRating: number | null;
};
```

This lets `type=all`, `type=movie`, and `type=show` share chart components while keeping metric
definitions clear:

- `all`: combined duration over time, movie time, TV time, movie count, episode count, fav decade
- `movie`: current movie stats
- `show`: watched shows from `user_media.status`, watched episodes from episode activity, TV time
  from episode activity, and rating from show-level personal ratings

### Performance boundary

The media expansion should not make ordinary pages slower:

- `/library`: one indexed paged query with poster-card fields only
- `/wishlist`: one indexed paged query with poster-card fields only
- `/movie/[id]`: movie detail only, no episode/show hydration
- `/show/[id]`: show metadata plus seasons/episodes
- `/show/[id]/episode/[episodeId]`: episode detail plus inherited show tags/ratings
- `/stats`: normalized analytics rows or view-backed aggregates, not full detail hydration

### TV sync and metadata backfill

Keep provider responsibilities separate:

```text
Trakt = user state
TMDB  = metadata and backfill
```

Trakt pull should import show ratings, show watchlist state, and watched episode history. TMDB should
fill show and episode metadata: titles, posters, genre, language, TMDB rating/vote count, season and
episode structure, episode airdate, runtime, plot, and still/poster assets.

Stats must not depend on a user opening the show detail page. When Trakt imports watched episodes,
Nodi should store the watch events immediately and prioritize TMDB metadata backfill for those
watched episodes. Episode counts can be reliable from watch history alone; TV duration becomes fully
accurate once episode runtime metadata is present.

Recommended enrichment order:

1. Store show-level metadata on save/import when available.
2. For imported watched episodes, resolve enough episode metadata for stats: season, episode,
   airdate, runtime, and show id.
3. Load full season/episode lists lazily when the user opens a show.
4. Use a background/batched TMDB backfill path to fill missing watched-episode metadata before
   unwatched episode-list metadata.

## 2. Why This Split Makes Sense

### TMDB for online search
Use TMDB for live movie search.

Reason:
- TMDB has a dedicated movie search endpoint: `GET /3/search/movie`
- TMDB supports a standard search -> details workflow
- TMDB has direct movie detail and credits endpoints
- TMDB metadata maps well to Nodi screens: title, release date, language, overview, poster, cast

Relevant official docs:
- TMDB search workflow: https://developer.themoviedb.org/docs/search-and-query-for-details
- TMDB movie search: https://developer.themoviedb.org/reference/search-movie
- TMDB movie details: https://developer.themoviedb.org/reference/movie-details
- TMDB movie credits: https://developer.themoviedb.org/reference/movie-credits

TMDB movie details also expose TMDB community rating fields such as `vote_average` and
`vote_count`, so TMDB rating can be shown in Movie Detail without additional provider complexity.

### Trakt for sync, not primary search
Trakt is better used as a sync peer for:
- watched history
- watchlist
- ratings

It should not be your primary online search layer because the app’s discovery and detail views need
consistent metadata and artwork coverage first.

### IMDb rating caveat
IMDb rating is possible, but not as frictionlessly as TMDB.

As of May 5, 2026, IMDb’s official API is provided through AWS Data Exchange and requires a
subscription / access workflow rather than a simple open consumer API. IMDb’s official docs show
GraphQL access for title ratings and search, but this is a separate integration surface and cost /
licensing decision.

Relevant official docs:
- IMDb API access: https://developer.imdb.com/documentation/api-documentation/getting-access/
- IMDb API overview: https://developer.imdb.com/documentation/api-documentation/
- IMDb sample title ratings query: https://developer.imdb.com/documentation/api-documentation/sample-queries/title-name

Recommendation:
- v1: show `your rating` + TMDB rating
- later: add IMDb rating only if you want to take on the AWS / licensing integration

## 3. Request Flow

### Search flow

```text
Client Search Input
  -> GET /api/search/movies?q=...
    -> Next.js route validates query
    -> Next.js route calls TMDB search
    -> Next.js route queries Supabase for matching tmdb_id rows
    -> Next.js route merges remote + local state
    -> returns normalized search results
```

Planned media search should use the same server-route pattern. The route can search movies, shows,
or both, but the client should receive a normalized `mediaType` plus local `mediaId`/status/rating
state. Provider-specific TMDB movie and TV shapes should stay in adapters.

### Detail hydration flow

```text
User taps search result
  -> /movie/tmdb/[tmdbId]
    -> fetch TMDB movie details
    -> fetch TMDB credits
    -> render read-only remote detail
    -> no database write yet
```

### Watch mutation flow

```text
User marks watched / changes rating / adds to watchlist
  -> watched/watchlist writes call the transactional apply_movie_watch_state RPC
  -> RPC updates user_movies, appends watch_logs when needed, and queues sync_events atomically
  -> rating-only writes still update Supabase directly and append sync_events
  -> background push to Trakt, batching adjacent compatible events into one provider request
  -> update sync status
```

### Scheduled sync flow

```text
Vercel Cron
  -> /api/sync/trakt/pull
    -> create sync_runs row
    -> load provider connection + cursors
    -> pull latest ratings/history/watchlist/list changes
    -> check cancellation at phase and batch checkpoints
    -> resolve provider ids
    -> upsert local rows and newly added list-derived tag links
    -> update cursors
    -> finish sync_runs row
    -> log sync_events
```

Trakt list imports are snapshot-based. Each list stores a `lists.<id>.snapshot` cursor. When a list's
item pages are fetched (because metadata changed or no prior snapshot exists), all current remote
movies and shows are tagged — not just additions. This is idempotent via upsert and ensures correctness
even if a prior run left tag links in a partial state (e.g. due to a list rename mid-sync). Remote list
removals advance the snapshot but do not remove local `user_movie_tags` or `user_media_tags`,
preserving local tag edits and removals unless a future strict reconciliation mode is added.

List pulls also store a `lists.<id>.metadata` cursor from Trakt list metadata. When that metadata is
unchanged and an item snapshot already exists, the pull reuses the snapshot and skips fetching the
list's item pages entirely.

Trakt pull keeps movie resolution lightweight. Unknown Trakt movies are stored as minimal local rows
with provider mappings, then TMDB detail, credits, posters, and runtime are filled later through
TMDB metadata backfill or lazy enrichment when the local movie detail page is opened.

TMDB metadata backfill runs in the browser via `POST /api/movies/tmdb/backfill?limit=50`. The UI
loops until `remaining === 0`, enriching pending media in successive batches of 50 with live
progress feedback. Trakt-imported shows are selected before movies; watched episode seasons are
loaded first so TV stats get runtime and airdate metadata before full show browsing hydration. Movie
backfill still makes two TMDB calls per movie (details + credits). A stop button interrupts the loop
between batches without leaving state inconsistent.

Recoverable item-level pull failures are stored in `sync_item_failures` before phase checkpoints,
list snapshots, or pull cursors advance. Pull summaries keep only capped `failureSamples` for UI
readability, while the retry rows keep the phase, item key, error, run id, and attempt count needed
to inspect or retry affected items later.

Active Trakt sync rows also keep item-level counters in addition to coarse run progress so the UI
can show provider-facing counts such as `41/143 history items` while a pull is still running.

## 4. Search Architecture

### Route contract

Use:

`GET /api/search/movies?q=<query>&page=<n>&language=<locale>`

This is your own app route, not a direct client-to-TMDB request.

### Why a server route is required

- provider secrets stay server-side
- you can debounce and rate-limit centrally
- you can merge TMDB results with local user state
- you can normalize the response shape so the client stays simple
- you can change providers later without rewriting the client

### Search route responsibilities

- validate `q`
- reject empty strings and extremely short noise
- trim and normalize whitespace
- call TMDB `GET /3/search/movie`
- optionally pass locale-aware `language`
- optionally pass `region` later if needed
- query local `movies` rows by `tmdb_id`
- join user state from `user_movies`
- return normalized merged results

### Recommended normalized response

```json
{
  "query": "perfect blue",
  "page": 1,
  "results": [
    {
      "tmdbId": 437,
      "localMovieId": "uuid-or-null",
      "title": "Perfect Blue",
      "originalTitle": "Perfect Blue",
      "releaseDate": "1997-02-28",
      "releaseYear": 1997,
      "originalLanguage": "ja",
      "posterPath": "/path.jpg",
      "overviewSnippet": "A pop singer's move into acting...",
      "genreIds": [16, 9648, 53],
      "alreadyInLibrary": true,
      "currentStatus": "watched",
      "personalRating": 8.5
    }
  ]
}
```

### Search UX behavior

- debounce input `250-350ms`
- do not query until 2-3 characters minimum
- cancel in-flight requests when query changes
- expose an explicit clear action once the field has text
- keep search progress local to the field and opening progress local to the selected result
- prefer server-side pagination
- show local-state badges in search results
- tapping a result should open the detail flow first

## 5. Detail Save Architecture

When a user selects a remote result, Nodi should keep browsing read-only until the user explicitly
saves the movie as watched, to-watch, rated, tagged, or synced.

### Fetch sequence

1. open `/movie/tmdb/[tmdbId]`
2. call TMDB movie details endpoint
3. call TMDB credits endpoint
4. render remote detail without writing local rows
5. on explicit save action, transform remote payload into local schema
6. upsert `movies`
7. replace/upsert `movie_cast`
8. ensure `provider_mappings` contains `tmdb` and `imdb` references where available
9. create or update `user_movies` / `watch_logs`

If a local movie exists only as a minimal Trakt-imported row, opening its local detail page may fetch
TMDB details and credits first, mark `tmdb_enriched_at`, and then render the enriched local record. A
missing TMDB token or transient TMDB failure must leave the minimal local page renderable.

### Why ingest on save

- explicit library actions get stable local movie ids
- stats and filters work off local schema only after a user saves the movie
- sync and tags do not depend on a live TMDB call for saved movies
- casual browsing does not pollute local storage

## 6. Hardening Boundaries

### Validation

All app-owned writes pass through `lib/db/validation.ts` before reaching Supabase. Validation is
kept in the server data layer rather than in individual UI components so Server Actions, API routes,
and sync code share the same rules.

Important validation choices:
- `YYYY-MM-DD` dates are checked by regex and UTC round-trip so impossible calendar dates are
  rejected.
- Watch actions require `watchedAt` when `status` is `watched`.
- Ratings are nullable and constrained to `0-10` with at most one decimal place.
- Payload validation preserves whether `personalRating` was omitted or explicitly cleared, because
  mutation code uses that distinction to avoid clobbering an existing rating.

### Pure transform seams

Provider and analytics transformations should stay easy to test without a live Supabase or provider
request. Current pure modules are:
- `lib/providers/tmdb/adapters.ts`
- `lib/providers/trakt/adapters.ts`
- `lib/db/queries/stats-transforms.ts`
- `lib/db/queries/insights-transforms.ts`
- `lib/db/mutations/movie-state.ts`

Tests live under `tests/` and run with `npm run test`. Vitest aliases `@/` to the repo root and
maps Next's `server-only` marker to an empty test stub so pure server modules can be imported safely
in a Node test environment.

### Route errors and empty states

The protected app shell has route-level fallbacks:
- `app/(shell)/error.tsx` for recoverable route rendering failures with retry and Movies actions.
- `app/(shell)/not-found.tsx` for missing movies or unknown shell routes.

Primary list and analytics routes render explicit empty states when there is no watched library,
watchlist, search result, or watch history. Movie detail keeps watched state compact in the hero,
surfaces full event history through a disclosure row plus sheet, and handles sparse provider metadata
by rendering empty cast/details copy instead of blank panels.

## 7. Database Boundaries

### App-owned data

Supabase owns:
- watch status
- watch logs
- personal ratings
- tags
- sync logs
- provider connections

### Provider-owned source data

TMDB and Trakt provide:
- metadata references
- upstream state to import or push

But neither should become the runtime source of truth for the app UI.

### Important schema rule

Split:
- `movies` for shared metadata
- `user_movies` for current per-user state
- `watch_logs` for history/events

That separation keeps stats accurate and sync manageable.

### Watched date requirement

Nodi needs explicit watched dates in `watch_logs` because:
- watched-over-time depends on real event dates
- monthly and yearly summaries depend on real event dates
- backfilled history must not collapse into a generic `watched=true` state

## 8. Security Model

### Secrets

Keep these server-side only:
- `SUPABASE_SECRET_KEY`

Provider credentials are user-owned:
- Trakt client id, client secret, access token, and refresh token are encrypted in the Next.js
  server with `PROVIDER_SECRETS_KEY` and stored per user as ciphertext in
  `provider_connection_secrets`.
- TMDB API Read Access Tokens are encrypted with the same app-held key and stored per user as
  ciphertext.
- Provider credentials must not be stored in app-wide provider env vars because that would share
  one provider identity across all users.
- Keep `PROVIDER_SECRETS_KEY` only in the deployment environment. If it is lost, existing provider
  credentials cannot be decrypted and users must reconnect providers.

### Client-safe env vars

Only expose:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`

### Access control

- user-facing reads and writes should use Supabase auth context
- metadata ingestion and sync jobs should use server-side privileged access
- RLS must protect all user-owned tables

### Multi-user scope

Nodi should support multiple users from day one, but only as a lightweight shared app model.

That means:
- every user owns their own `user_movies`, `watch_logs`, `tags`, and provider connections
- no admin dashboards or moderation tooling are required for v1
- auth and RLS still need to be treated as first-class because the product is not single-user

## 9. Deployment Shape

### Vercel

Use Vercel for:
- Next.js frontend
- route handlers
- cron-triggered sync routes

### Supabase

Use Supabase for:
- auth
- Postgres
- optional storage if you later cache user-uploaded assets

### PWA

Use:
- manifest
- installable app shell
- service worker for shell caching and basic offline resilience

For v1, online-first is fine. No offline mutation support is required.

## 10. Current Route Map

### App routes

- `/auth`
- `/movies`
  - URL filters: `genre`, `language`, repeated `tag`, `ratingOp`, `rating`, `year`, `month`
  - Insights return helpers: `from=stats`, `returnTo=/insights...`
  - `month` (`YYYY-MM`) takes precedence over `year` (`YYYY`) when both are present
- `/to-watch`
- `/insights` (`/stats` redirects here)
  - `type=all|movie|show`, default `all`
  - all-time totals come from `buildMediaLibraryStats`; companion habits and this-year numbers come
    from `buildInsights` in `lib/db/queries/insights-transforms.ts`, both fed by one `getMediaStatsInput`; season completion reads
    per-season totals from the `show_season_episode_counts` view

### Planned library routes

- `/library`
  - replaces `/movies`
  - `type=all|movie|show`, default `all`
  - keeps existing genre, language, tag, rating, year, and month filters where meaningful
- `/wishlist`
  - replaces `/to-watch`
  - `type=all|movie|show`, default `all`
- `/show/[showId]`
  - show overview and/or dense episode list
  - show-level tags, personal rating, TMDB rating, TMDB vote count, and watched state
- `/show/[showId]/episode/[episodeId]`
  - episode detail with poster, plot, airdate, studio, duration, show rating, TMDB rating/vote
    context, and show tags
- `/insights`
  - `type=all|movie|show`, default `all`
- `/search`
- `/movie/[movieId]`
- `/movie/tmdb/[tmdbId]`
- `/settings`
- `/settings/sync`
- `/settings/sync/tmdb`
- `/settings/sync/trakt`

### API routes

- `GET /api/search/movies`
- `GET /api/movies/tmdb/[tmdbId]`
- `GET /api/providers/trakt/connect`
- `GET /api/providers/trakt/callback`
- `POST /api/sync/trakt/push`
- `POST /api/sync/trakt/pull`
- `POST /api/sync/trakt/stop`
- `GET /api/sync/trakt/status`

Movie status, rating, watch-date, tag, TMDB save, and provider credential writes are implemented as
authenticated Server Actions. They share the same validation and mutation modules as route handlers.

## 11. Verification

Use these commands before considering hardening work complete:

```bash
npm run test
npm run lint
npm run build
```

Basic production smoke checks should include:
- `/auth` renders.
- Protected shell routes such as `/movies` redirect unauthenticated users to `/auth?next=...`.
- PWA public assets such as `/manifest.webmanifest` and `/offline.html` return `200`.

Authenticated happy-path checks still require a Supabase session plus user-owned TMDB/Trakt
credentials.

## 12. Sync UI Requirements

The app should expose sync state in a dedicated settings area.

Minimum v1 requirements:
- connect / disconnect Trakt
- show provider connection state
- show last successful sync timestamp
- show current sync health: synced, pending, error
- allow stopping the active sync run
- allow manual sync retry

Recommended data sources:
- `provider_connections.status`
- latest successful `sync_runs.finished_at`
- current active `sync_runs` progress
- count of pending/error `sync_events`

## 13. Recommended v1 Technical Scope

Build v1 as:
- lightweight multi-user
- movie-only
- TMDB online search and metadata
- Supabase source of truth
- Trakt sync for watched/watchlist/ratings and list imports into local tags
- online-first PWA

That scope is large enough to be useful and still small enough to ship without overcomplicating the
data model or provider layer.
