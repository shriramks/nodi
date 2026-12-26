import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createSupabaseAdminClient: vi.fn(),
  createSupabaseServerClient: vi.fn(),
  createSyncEvent: vi.fn(),
  requireUser: vi.fn(),
  upsertTag: vi.fn(),
}));

vi.mock("@/lib/auth/server", () => ({
  requireUser: mocks.requireUser,
}));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseAdminClient: mocks.createSupabaseAdminClient,
  createSupabaseServerClient: mocks.createSupabaseServerClient,
}));

vi.mock("@/lib/db/mutations/sync", () => ({
  createSyncEvent: mocks.createSyncEvent,
  queueTraktPushEvent: (eventType: string, payload: Record<string, unknown>) =>
    mocks.createSyncEvent({
      direction: "push",
      eventType,
      payload,
      provider: "trakt",
      status: "pending",
    }),
}));

vi.mock("@/lib/db/mutations/tags", () => ({
  upsertTag: mocks.upsertTag,
}));

import {
  addMediaMovieWatchDate,
  createAndAttachTagToMediaShow,
  createAndAttachTagToMediaMovie,
  detachTagFromMediaMovie,
  detachTagFromMediaShow,
  ingestPreparedTmdbShow,
  markMediaEpisodeWatched,
  markMediaSeasonWatched,
  removeUserMediaMovie,
  setMediaShowStatus,
  setMediaMovieWatchStatus,
  updateMediaSeasonRating,
  updateMediaShowRating,
  updateMediaMovieRating,
} from "@/lib/db/mutations/media";

const movieId = "00000000-0000-4000-8000-000000000000";
const showId = "00000000-0000-4000-8000-000000000001";
const userId = "10000000-0000-4000-8000-000000000000";
const userMediaId = "20000000-0000-4000-8000-000000000000";
const watchActivityId = "30000000-0000-4000-8000-000000000000";
const tagId = "40000000-0000-4000-8000-000000000000";
const watchedAt = "2026-05-02T12:00:00.000Z";

const watchedUserMedia = {
  added_at: "2026-05-01T00:00:00.000Z",
  completed_at: watchedAt,
  completion_mode: "manual" as const,
  id: userMediaId,
  last_watched_at: watchedAt,
  media_id: movieId,
  personal_rating: null,
  season_ratings: {},
  status: "done" as const,
  updated_at: watchedAt,
  user_id: userId,
  watchlisted_at: null,
};

const watchActivity = {
  created_at: watchedAt,
  episode_id: null,
  id: watchActivityId,
  media_id: movieId,
  notes: null,
  provider_event_id: null,
  source: "manual" as const,
  user_id: userId,
  watched_at: watchedAt,
};

function createQuery(result: unknown) {
  const query = {
    delete: vi.fn(),
    eq: vi.fn(),
    insert: vi.fn(),
    in: vi.fn(),
    limit: vi.fn(),
    lte: vi.fn(),
    maybeSingle: vi.fn(),
    neq: vi.fn(),
    order: vi.fn(),
    or: vi.fn(),
    select: vi.fn(),
    single: vi.fn(),
    then: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
    result,
  };

  query.delete.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.insert.mockReturnValue(query);
  query.in.mockReturnValue(query);
  query.limit.mockReturnValue(query);
  query.lte.mockReturnValue(query);
  query.neq.mockReturnValue(query);
  query.order.mockReturnValue(query);
  query.or.mockReturnValue(query);
  query.select.mockReturnValue(query);
  query.update.mockReturnValue(query);
  query.upsert.mockReturnValue(query);
  query.single.mockResolvedValue(result);
  query.maybeSingle.mockResolvedValue(result);
  query.then.mockImplementation((resolve, reject) =>
    Promise.resolve(result).then(resolve, reject),
  );

  return query;
}

function createSupabaseWithQueues(queriesByTable: Record<string, ReturnType<typeof createQuery>[]>) {
  const from = vi.fn((table: string) => {
    const query = queriesByTable[table]?.shift();

    if (!query) {
      throw new Error(`Unexpected table query: ${table}`);
    }

    return query;
  });

  mocks.createSupabaseServerClient.mockResolvedValue({ from });

  return { from };
}

function createSupabaseAdminWithQueues(
  queriesByTable: Record<string, ReturnType<typeof createQuery>[]>,
) {
  const from = vi.fn((table: string) => {
    const query = queriesByTable[table]?.shift();

    if (!query) {
      throw new Error(`Unexpected admin table query: ${table}`);
    }

    return query;
  });

  mocks.createSupabaseAdminClient.mockReturnValue({ from });

  return { from };
}

describe("media movie mutations", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.requireUser.mockResolvedValue({ id: userId });
    mocks.createSyncEvent.mockResolvedValue({ id: "sync-event-id" });
    mocks.upsertTag.mockResolvedValue({
      created_at: "2026-05-01T00:00:00.000Z",
      id: tagId,
      name: "Noir",
      normalized_name: "noir",
      user_id: userId,
    });
  });

  it("ingests TMDB show metadata, episodes, and provider mappings", async () => {
    const show = {
      backdrop_path: "/backdrop.jpg",
      created_at: "2026-05-26T00:00:00.000Z",
      episode_count: 2,
      first_air_date: "2008-01-20",
      id: "50000000-0000-4000-8000-000000000000",
      metadata_updated_at: "2026-05-26T00:00:00.000Z",
      network: "AMC",
      original_language: "en",
      original_title: "Example Show",
      overview: "Overview",
      popularity: 100,
      poster_path: "/poster.jpg",
      primary_genre_id: 18,
      primary_genre_name: "Drama",
      release_date: null,
      release_year: 2008,
      runtime_minutes: 47,
      season_count: 1,
      studio: "High Bridge",
      title: "Example Show",
      tmdb_enriched_at: "2026-05-26T00:00:00.000Z",
      tmdb_vote_average: 8.9,
      tmdb_vote_count: 1000,
      type: "show" as const,
    };
    const episodes = [
      {
        air_date: "2008-01-20",
        created_at: "2026-05-26T00:00:00.000Z",
        episode_number: 1,
        id: "60000000-0000-4000-8000-000000000000",
        metadata_updated_at: "2026-05-26T00:00:00.000Z",
        overview: "Pilot overview",
        poster_path: "/season.jpg",
        runtime_minutes: 47,
        season_number: 1,
        show_id: show.id,
        still_path: "/pilot.jpg",
        title: "Pilot",
      },
      {
        air_date: "2008-01-27",
        created_at: "2026-05-26T00:00:00.000Z",
        episode_number: 2,
        id: "60000000-0000-4000-8000-000000000001",
        metadata_updated_at: "2026-05-26T00:00:00.000Z",
        overview: null,
        poster_path: "/season.jpg",
        runtime_minutes: 48,
        season_number: 1,
        show_id: show.id,
        still_path: "/second.jpg",
        title: "Second",
      },
    ];
    const existingShowMapping = createQuery({ data: null, error: null });
    const showUpsert = createQuery({ data: show, error: null });
    const showMappingUpsert = createQuery({ data: null, error: null });
    const existingEpisodeMappings = createQuery({ data: [], error: null });
    const existingEpisodesForShow = createQuery({ data: [], error: null });
    const episodesUpsert = createQuery({ data: episodes, error: null });
    const episodeMappingsUpsert = createQuery({ data: null, error: null });
    const { from } = createSupabaseAdminWithQueues({
      episodes: [existingEpisodesForShow, episodesUpsert],
      media_items: [showUpsert],
      media_provider_mappings: [
        existingShowMapping,
        showMappingUpsert,
        existingEpisodeMappings,
        episodeMappingsUpsert,
      ],
    });

    await expect(
      ingestPreparedTmdbShow({
        show: {
          tmdbId: 1396,
          title: "Example Show",
          originalTitle: "Example Show",
          firstAirDate: "2008-01-20",
          primaryGenreId: 18,
          primaryGenreName: "Drama",
          originalLanguage: "en",
          overview: "Overview",
          posterPath: "/poster.jpg",
          backdropPath: "/backdrop.jpg",
          runtimeMinutes: 47,
          tmdbVoteAverage: 8.9,
          tmdbVoteCount: 1000,
          popularity: 100,
          studio: "High Bridge",
          network: "AMC",
          seasonCount: 1,
          episodeCount: 2,
        },
        episodes: [
          {
            tmdbId: 62085,
            seasonNumber: 1,
            episodeNumber: 1,
            title: "Pilot",
            airDate: "2008-01-20",
            runtimeMinutes: 47,
            overview: "Pilot overview",
            posterPath: "/season.jpg",
            stillPath: "/pilot.jpg",
          },
          {
            tmdbId: 62086,
            seasonNumber: 1,
            episodeNumber: 2,
            title: "Second",
            airDate: "2008-01-27",
            runtimeMinutes: 48,
            overview: null,
            posterPath: "/season.jpg",
            stillPath: "/second.jpg",
          },
        ],
      }),
    ).resolves.toEqual(show);

    expect(from).toHaveBeenCalledWith("media_items");
    expect(from).toHaveBeenCalledWith("episodes");
    expect(existingShowMapping.eq).toHaveBeenCalledWith("provider_media_type", "show");
    expect(existingShowMapping.eq).toHaveBeenCalledWith("provider_id", "1396");
    expect(showUpsert.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        first_air_date: "2008-01-20",
        network: "AMC",
        release_date: null,
        studio: "High Bridge",
        title: "Example Show",
        tmdb_vote_average: 8.9,
        tmdb_vote_count: 1000,
        type: "show",
      }),
      { onConflict: "id" },
    );
    expect(showMappingUpsert.upsert).toHaveBeenCalledWith(
      {
        episode_id: null,
        media_id: show.id,
        provider: "tmdb",
        provider_id: "1396",
        provider_media_type: "show",
      },
      { onConflict: "provider,provider_media_type,provider_id" },
    );
    expect(existingEpisodeMappings.in).toHaveBeenCalledWith("provider_id", ["62085", "62086"]);
    expect(episodesUpsert.upsert).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          episode_number: 1,
          season_number: 1,
          show_id: show.id,
          still_path: "/pilot.jpg",
          title: "Pilot",
        }),
        expect.objectContaining({
          episode_number: 2,
          season_number: 1,
          show_id: show.id,
          still_path: "/second.jpg",
          title: "Second",
        }),
      ],
      { onConflict: "show_id,season_number,episode_number" },
    );
    // Every row gets an explicit id (existing or freshly generated) so a batch
    // mixing new and pre-existing episodes never sends PostgREST a
    // heterogeneous JSON array -- see the comment in ingestPreparedTmdbShow.
    const upsertedEpisodeRows = episodesUpsert.upsert.mock.calls[0]?.[0] as { id: string }[];
    upsertedEpisodeRows.forEach((row) => {
      expect(row.id).toMatch(/^[0-9a-f-]{36}$/i);
    });
    expect(new Set(upsertedEpisodeRows.map((row) => row.id)).size).toBe(
      upsertedEpisodeRows.length,
    );
    expect(episodeMappingsUpsert.upsert).toHaveBeenCalledWith(
      [
        {
          episode_id: episodes[0].id,
          media_id: null,
          provider: "tmdb",
          provider_id: "62085",
          provider_media_type: "episode",
        },
        {
          episode_id: episodes[1].id,
          media_id: null,
          provider: "tmdb",
          provider_id: "62086",
          provider_media_type: "episode",
        },
      ],
      { onConflict: "provider,provider_media_type,provider_id" },
    );
  });

  it("defers an existing show's metadata bump until after episodes ingest (BUG-003 hardening)", async () => {
    const existingShowId = "50000000-0000-4000-8000-000000000000";
    const show = {
      backdrop_path: "/backdrop.jpg",
      created_at: "2026-05-26T00:00:00.000Z",
      episode_count: 3,
      first_air_date: "2008-01-20",
      id: existingShowId,
      metadata_updated_at: "2026-05-26T00:00:00.000Z",
      network: "AMC",
      original_language: "en",
      original_title: "Example Show",
      overview: "Overview",
      popularity: 100,
      poster_path: "/poster.jpg",
      primary_genre_id: 18,
      primary_genre_name: "Drama",
      release_date: null,
      release_year: 2008,
      runtime_minutes: 47,
      season_count: 2,
      studio: "High Bridge",
      title: "Example Show",
      tmdb_enriched_at: "2026-05-26T00:00:00.000Z",
      tmdb_vote_average: 8.9,
      tmdb_vote_count: 1000,
      type: "show" as const,
    };
    const newSeasonEpisode = {
      air_date: "2009-01-11",
      created_at: "2026-05-26T00:00:00.000Z",
      episode_number: 1,
      id: "60000000-0000-4000-8000-000000000002",
      metadata_updated_at: "2026-05-26T00:00:00.000Z",
      overview: "Season 2 premiere",
      poster_path: "/season2.jpg",
      runtime_minutes: 47,
      season_number: 2,
      show_id: existingShowId,
      still_path: "/s2e1.jpg",
      title: "Premiere",
    };
    const existingShowMapping = createQuery({ data: { media_id: existingShowId }, error: null });
    const showUpsert = createQuery({ data: show, error: null });
    const showMappingUpsert = createQuery({ data: null, error: null });
    const existingEpisodeMappings = createQuery({ data: [], error: null });
    const existingEpisodesForShow = createQuery({ data: [], error: null });
    const episodesUpsert = createQuery({ data: [newSeasonEpisode], error: null });
    const episodeMappingsUpsert = createQuery({ data: null, error: null });
    const { from } = createSupabaseAdminWithQueues({
      episodes: [existingEpisodesForShow, episodesUpsert],
      media_items: [showUpsert],
      media_provider_mappings: [
        existingShowMapping,
        existingEpisodeMappings,
        episodeMappingsUpsert,
        showMappingUpsert,
      ],
    });

    await expect(
      ingestPreparedTmdbShow({
        show: {
          tmdbId: 1396,
          title: "Example Show",
          originalTitle: "Example Show",
          firstAirDate: "2008-01-20",
          primaryGenreId: 18,
          primaryGenreName: "Drama",
          originalLanguage: "en",
          overview: "Overview",
          posterPath: "/poster.jpg",
          backdropPath: "/backdrop.jpg",
          runtimeMinutes: 47,
          tmdbVoteAverage: 8.9,
          tmdbVoteCount: 1000,
          popularity: 100,
          studio: "High Bridge",
          network: "AMC",
          seasonCount: 2,
          episodeCount: 3,
        },
        episodes: [
          {
            tmdbId: 99001,
            seasonNumber: 2,
            episodeNumber: 1,
            title: "Premiere",
            airDate: "2009-01-11",
            runtimeMinutes: 47,
            overview: "Season 2 premiere",
            posterPath: "/season2.jpg",
            stillPath: "/s2e1.jpg",
          },
        ],
      }),
    ).resolves.toEqual(show);

    // The media_items write (which bumps metadata_updated_at/episode_count --
    // the columns that signal "did this sync succeed") must land after the
    // episodes write, not before it -- see BUG-003 / Todo #188.
    const tableCallOrder = from.mock.calls.map((call) => call[0]);
    const mediaItemsIndex = tableCallOrder.indexOf("media_items");
    const episodesUpsertIndex = tableCallOrder.lastIndexOf("episodes");
    expect(mediaItemsIndex).toBeGreaterThan(episodesUpsertIndex);
    expect(showUpsert.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ id: existingShowId }),
      { onConflict: "id" },
    );
  });

  it("never bumps an existing show's metadata when the episode upsert fails (BUG-003 hardening)", async () => {
    const existingShowId = "50000000-0000-4000-8000-000000000000";
    const existingShowMapping = createQuery({ data: { media_id: existingShowId }, error: null });
    const existingEpisodeMappings = createQuery({ data: [], error: null });
    const existingEpisodesForShow = createQuery({ data: [], error: null });
    const episodesUpsertFailure = createQuery({
      data: null,
      error: { code: "23502", message: 'null value in column "id"' },
    });
    const { from } = createSupabaseAdminWithQueues({
      episodes: [existingEpisodesForShow, episodesUpsertFailure],
      media_provider_mappings: [existingShowMapping, existingEpisodeMappings],
    });

    await expect(
      ingestPreparedTmdbShow({
        show: {
          tmdbId: 1396,
          title: "Example Show",
          originalTitle: "Example Show",
          firstAirDate: "2008-01-20",
          primaryGenreId: 18,
          primaryGenreName: "Drama",
          originalLanguage: "en",
          overview: "Overview",
          posterPath: "/poster.jpg",
          backdropPath: "/backdrop.jpg",
          runtimeMinutes: 47,
          tmdbVoteAverage: 8.9,
          tmdbVoteCount: 1000,
          popularity: 100,
          studio: "High Bridge",
          network: "AMC",
          seasonCount: 2,
          episodeCount: 3,
        },
        episodes: [
          {
            tmdbId: 99001,
            seasonNumber: 2,
            episodeNumber: 1,
            title: "Premiere",
            airDate: "2009-01-11",
            runtimeMinutes: 47,
            overview: "Season 2 premiere",
            posterPath: "/season2.jpg",
            stillPath: "/s2e1.jpg",
          },
        ],
      }),
    ).rejects.toThrow();

    expect(from).not.toHaveBeenCalledWith("media_items");
  });

  it("marks watched through media tables and queues the current movie push event", async () => {
    const userMediaUpsert = createQuery({ data: watchedUserMedia, error: null });
    const activityInsert = createQuery({ data: watchActivity, error: null });
    const latestActivity = createQuery({ data: { watched_at: watchedAt }, error: null });
    const userMediaRefresh = createQuery({ data: watchedUserMedia, error: null });
    const { from } = createSupabaseWithQueues({
      media_watch_activity: [activityInsert, latestActivity],
      user_media: [userMediaUpsert, userMediaRefresh],
    });

    await expect(
      setMediaMovieWatchStatus({
        movieId,
        source: "manual",
        status: "watched",
        watchedAt,
      }),
    ).resolves.toEqual({
      userMedia: watchedUserMedia,
      watchActivity,
    });

    expect(from).toHaveBeenCalledWith("user_media");
    expect(from).toHaveBeenCalledWith("media_watch_activity");
    expect(userMediaUpsert.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        completed_at: watchedAt,
        completion_mode: "manual",
        last_watched_at: watchedAt,
        media_id: movieId,
        status: "done",
        user_id: userId,
        watchlisted_at: null,
      }),
      { onConflict: "user_id,media_id" },
    );
    expect(activityInsert.insert).toHaveBeenCalledWith({
      media_id: movieId,
      notes: null,
      provider_event_id: null,
      source: "manual",
      user_id: userId,
      watched_at: watchedAt,
    });
    expect(mocks.createSyncEvent).toHaveBeenCalledWith({
      direction: "push",
      eventType: "movie.mark_watched",
      payload: {
        movieId,
        personalRating: null,
        userMovieId: userMediaId,
        watchLogId: watchActivityId,
        watchedAt,
      },
      provider: "trakt",
      status: "pending",
    });
  });

  it("saves a show wishlist state and queues a show sync event", async () => {
    const userShowMedia = {
      ...watchedUserMedia,
      completed_at: null,
      completion_mode: null,
      id: "20000000-0000-4000-8000-000000000001",
      last_watched_at: null,
      media_id: showId,
      status: "wishlist" as const,
      watchlisted_at: "2026-05-01T00:00:00.000Z",
    };
    const showLookup = createQuery({ data: { id: showId, type: "show" }, error: null });
    const userMediaUpsert = createQuery({ data: userShowMedia, error: null });
    const { from } = createSupabaseWithQueues({
      media_items: [showLookup],
      user_media: [userMediaUpsert],
    });

    await expect(setMediaShowStatus(showId, "wishlist")).resolves.toEqual(userShowMedia);

    expect(from).toHaveBeenCalledWith("media_items");
    expect(from).toHaveBeenCalledWith("user_media");
    expect(showLookup.eq).toHaveBeenCalledWith("id", showId);
    expect(showLookup.eq).toHaveBeenCalledWith("type", "show");
    expect(userMediaUpsert.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        completed_at: null,
        completion_mode: null,
        last_watched_at: null,
        media_id: showId,
        status: "wishlist",
        user_id: userId,
      }),
      { onConflict: "user_id,media_id" },
    );
    expect(mocks.createSyncEvent).toHaveBeenCalledWith({
      direction: "push",
      eventType: "show.add_to_watchlist",
      payload: {
        showId,
        userMediaId: userShowMedia.id,
        watchlistedAt: userShowMedia.watchlisted_at,
      },
      provider: "trakt",
      status: "pending",
    });
  });

  it("manually marks a show watched without writing episode activity", async () => {
    const lastWatchedAt = "2026-05-04T12:00:00.000Z";
    const userShowMedia = {
      ...watchedUserMedia,
      completed_at: "2026-05-04T12:01:00.000Z",
      completion_mode: "manual" as const,
      id: "20000000-0000-4000-8000-000000000001",
      last_watched_at: lastWatchedAt,
      media_id: showId,
      status: "done" as const,
      watchlisted_at: null,
    };
    const showLookup = createQuery({ data: { id: showId, type: "show" }, error: null });
    const latestActivity = createQuery({ data: { watched_at: lastWatchedAt }, error: null });
    const userMediaUpsert = createQuery({ data: userShowMedia, error: null });
    createSupabaseWithQueues({
      media_items: [showLookup],
      media_watch_activity: [latestActivity],
      user_media: [userMediaUpsert],
    });

    await expect(setMediaShowStatus(showId, "done")).resolves.toEqual(userShowMedia);

    expect(userMediaUpsert.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        completion_mode: "manual",
        last_watched_at: lastWatchedAt,
        media_id: showId,
        status: "done",
        user_id: userId,
        watchlisted_at: null,
      }),
      { onConflict: "user_id,media_id" },
    );
    expect(mocks.createSyncEvent).not.toHaveBeenCalled();
  });

  it("auto-completes a show when all aired episodes are watched", async () => {
    const episodeId = "60000000-0000-4000-8000-000000000000";
    const episode = {
      air_date: "2026-05-01",
      created_at: "2026-05-01T00:00:00.000Z",
      episode_number: 1,
      id: episodeId,
      metadata_updated_at: "2026-05-01T00:00:00.000Z",
      overview: null,
      poster_path: null,
      runtime_minutes: 44,
      season_number: 1,
      show_id: showId,
      still_path: null,
      title: "Pilot",
    };
    const userShowMedia = {
      ...watchedUserMedia,
      completed_at: watchedAt,
      completion_mode: "auto_all_aired" as const,
      id: "20000000-0000-4000-8000-000000000001",
      last_watched_at: watchedAt,
      media_id: showId,
      status: "done" as const,
      watchlisted_at: null,
    };
    const showLookup = createQuery({ data: { id: showId, type: "show" }, error: null });
    const episodeLookup = createQuery({ data: episode, error: null });
    const previousContext = createQuery({
      data: { with_companion: true, place: "home" },
      error: null,
    });
    const activityInsert = createQuery({
      data: {
        ...watchActivity,
        episode_id: episodeId,
        media_id: showId,
      },
      error: null,
    });
    const currentUserMedia = createQuery({ data: null, error: null });
    const latestActivity = createQuery({ data: { watched_at: watchedAt }, error: null });
    const airedEpisodes = createQuery({ data: [{ id: episodeId }], error: null });
    const watchedRows = createQuery({
      data: [{ episode_id: episodeId, watched_at: watchedAt }],
      error: null,
    });
    const userMediaUpsert = createQuery({ data: userShowMedia, error: null });
    createSupabaseWithQueues({
      episodes: [episodeLookup, airedEpisodes],
      media_items: [showLookup],
      media_watch_activity: [previousContext, activityInsert, latestActivity, watchedRows],
      user_media: [currentUserMedia, userMediaUpsert],
    });

    await expect(
      markMediaEpisodeWatched(showId, episodeId, {
        source: "manual",
        watchedAt,
      }),
    ).resolves.toMatchObject({
      userMedia: {
        completion_mode: "auto_all_aired",
        status: "done",
      },
    });

    expect(activityInsert.insert).toHaveBeenCalledWith(
      expect.objectContaining({ with_companion: true, place: "home" }),
    );
    expect(userMediaUpsert.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        completed_at: watchedAt,
        completion_mode: "auto_all_aired",
        last_watched_at: watchedAt,
        media_id: showId,
        status: "done",
      }),
      { onConflict: "user_id,media_id" },
    );
  });

  it("marks a season watched and queues episode sync events", async () => {
    const episodeOneId = "60000000-0000-4000-8000-000000000000";
    const episodeTwoId = "60000000-0000-4000-8000-000000000001";
    const userShowMedia = {
      ...watchedUserMedia,
      completed_at: null,
      completion_mode: null,
      id: "20000000-0000-4000-8000-000000000001",
      last_watched_at: watchedAt,
      media_id: showId,
      status: "watching" as const,
      watchlisted_at: null,
    };
    const showLookup = createQuery({ data: { id: showId, type: "show" }, error: null });
    const seasonEpisodes = createQuery({
      data: [{ id: episodeOneId }, { id: episodeTwoId }],
      error: null,
    });
    const existingActivity = createQuery({ data: [], error: null });
    const previousContext = createQuery({ data: null, error: null });
    const activityInsert = createQuery({ data: [{ id: watchActivityId }], error: null });
    const currentUserMedia = createQuery({ data: null, error: null });
    const latestActivity = createQuery({ data: { watched_at: watchedAt }, error: null });
    const airedEpisodes = createQuery({
      data: [{ id: episodeOneId }, { id: episodeTwoId }],
      error: null,
    });
    const watchedRows = createQuery({
      data: [
        { episode_id: episodeOneId, watched_at: watchedAt },
        { episode_id: episodeTwoId, watched_at: watchedAt },
      ],
      error: null,
    });
    const userMediaUpsert = createQuery({ data: userShowMedia, error: null });
    createSupabaseWithQueues({
      episodes: [seasonEpisodes, airedEpisodes],
      media_items: [showLookup],
      media_watch_activity: [
        existingActivity,
        previousContext,
        activityInsert,
        latestActivity,
        watchedRows,
      ],
      user_media: [currentUserMedia, userMediaUpsert],
    });

    await expect(markMediaSeasonWatched(showId, 1)).resolves.toMatchObject({
      userMedia: { media_id: showId, status: "watching" },
      watch: { ids: [watchActivityId], withCompanion: false, place: null },
    });

    expect(activityInsert.insert).toHaveBeenCalledWith([
      expect.objectContaining({
        episode_id: episodeOneId,
        media_id: showId,
        source: "manual",
      }),
      expect.objectContaining({
        episode_id: episodeTwoId,
        media_id: showId,
        source: "manual",
      }),
    ]);
    expect(mocks.createSyncEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "episode.mark_watched",
        payload: expect.objectContaining({
          episodeId: episodeOneId,
          showId,
        }),
      }),
    );
    expect(mocks.createSyncEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "episode.mark_watched",
        payload: expect.objectContaining({
          episodeId: episodeTwoId,
          showId,
        }),
      }),
    );
  });

  it("moves a movie to the media wishlist without writing watch activity", async () => {
    const wishlistUserMedia = {
      ...watchedUserMedia,
      completed_at: null,
      completion_mode: null,
      last_watched_at: null,
      status: "wishlist" as const,
      watchlisted_at: "2026-05-03T12:00:00.000Z",
    };
    const userMediaUpsert = createQuery({ data: wishlistUserMedia, error: null });
    createSupabaseWithQueues({
      user_media: [userMediaUpsert],
    });

    await expect(
      setMediaMovieWatchStatus({
        movieId,
        personalRating: null,
        status: "to_watch",
      }),
    ).resolves.toEqual({
      userMedia: wishlistUserMedia,
      watchActivity: null,
    });

    expect(userMediaUpsert.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        completed_at: null,
        completion_mode: null,
        last_watched_at: null,
        media_id: movieId,
        personal_rating: null,
        status: "wishlist",
        user_id: userId,
        watchlisted_at: expect.any(String),
      }),
      { onConflict: "user_id,media_id" },
    );
    expect(mocks.createSyncEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "movie.add_to_watchlist",
      }),
    );
  });

  it("adds a repeat watch date and skips outbound sync for inbound Trakt writes", async () => {
    const userMediaUpsert = createQuery({ data: watchedUserMedia, error: null });
    const activityInsert = createQuery({
      data: {
        ...watchActivity,
        provider_event_id: "trakt-history-1",
        source: "trakt_sync",
      },
      error: null,
    });
    const latestActivity = createQuery({ data: { watched_at: watchedAt }, error: null });
    const userMediaRefresh = createQuery({ data: watchedUserMedia, error: null });
    createSupabaseWithQueues({
      media_watch_activity: [activityInsert, latestActivity],
      user_media: [userMediaUpsert, userMediaRefresh],
    });

    await expect(
      addMediaMovieWatchDate(movieId, {
        providerEventId: "trakt-history-1",
        source: "trakt_sync",
        watchedAt,
      }),
    ).resolves.toMatchObject({
      watchActivity: {
        provider_event_id: "trakt-history-1",
        source: "trakt_sync",
      },
    });

    expect(mocks.createSyncEvent).not.toHaveBeenCalled();
  });

  it("updates ratings through user_media and keeps the legacy movie sync payload", async () => {
    const ratingUpdate = createQuery({
      data: {
        ...watchedUserMedia,
        personal_rating: 8,
      },
      error: null,
    });
    createSupabaseWithQueues({
      user_media: [ratingUpdate],
    });

    await expect(updateMediaMovieRating(movieId, { personalRating: 8 })).resolves.toMatchObject({
      personal_rating: 8,
    });

    expect(ratingUpdate.update).toHaveBeenCalledWith({ personal_rating: 8 });
    expect(ratingUpdate.eq).toHaveBeenCalledWith("media_id", movieId);
    expect(mocks.createSyncEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "movie.rating.set",
        payload: {
          movieId,
          personalRating: 8,
          userMovieId: userMediaId,
        },
      }),
    );
  });

  it("updates show ratings through user_media and queues a show sync event", async () => {
    const ratingUpdate = createQuery({
      data: {
        ...watchedUserMedia,
        media_id: showId,
        personal_rating: 9,
      },
      error: null,
    });
    createSupabaseWithQueues({
      user_media: [ratingUpdate],
    });

    await expect(updateMediaShowRating(showId, { personalRating: 9 })).resolves.toMatchObject({
      personal_rating: 9,
    });

    expect(ratingUpdate.update).toHaveBeenCalledWith({ personal_rating: 9 });
    expect(ratingUpdate.eq).toHaveBeenCalledWith("media_id", showId);
    expect(mocks.createSyncEvent).toHaveBeenCalledWith({
      direction: "push",
      eventType: "show.rating.set",
      payload: {
        personalRating: 9,
        showId,
        userMediaId,
      },
      provider: "trakt",
      status: "pending",
    });
  });

  it("rates a season, overwrites the show rating with the rounded-up average, and queues a sync", async () => {
    const load = createQuery({
      data: { id: userMediaId, personal_rating: 10, season_ratings: { "1": 9 } },
      error: null,
    });
    const save = createQuery({
      data: { ...watchedUserMedia, media_id: showId, personal_rating: 9, season_ratings: { "1": 9, "2": 8 } },
      error: null,
    });
    createSupabaseWithQueues({ user_media: [load, save] });

    await updateMediaSeasonRating(showId, 2, 8);

    expect(save.update).toHaveBeenCalledWith({
      personal_rating: 9,
      season_ratings: { "1": 9, "2": 8 },
    });
    expect(mocks.createSyncEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "show.rating.set",
        payload: { personalRating: 9, showId, userMediaId },
      }),
    );
  });

  it("clearing the last season rating leaves the show rating untouched", async () => {
    const load = createQuery({
      data: { id: userMediaId, personal_rating: 9, season_ratings: { "1": 9 } },
      error: null,
    });
    const save = createQuery({
      data: { ...watchedUserMedia, media_id: showId, personal_rating: 9 },
      error: null,
    });
    createSupabaseWithQueues({ user_media: [load, save] });

    await updateMediaSeasonRating(showId, 1, null);

    expect(save.update).toHaveBeenCalledWith({ season_ratings: {} });
    expect(mocks.createSyncEvent).not.toHaveBeenCalled();
  });

  it("rejects out-of-range season ratings and season numbers", async () => {
    await expect(updateMediaSeasonRating(showId, 1, 2)).rejects.toThrow();
    await expect(updateMediaSeasonRating(showId, 0, 8)).rejects.toThrow();
  });

  it("creates, attaches, and detaches tags through user_media_tags", async () => {
    const attach = createQuery({
      data: {
        created_at: "2026-05-01T00:00:00.000Z",
        media_id: movieId,
        tag_id: tagId,
        user_id: userId,
      },
      error: null,
    });
    const detach = createQuery({ data: null, error: null });
    createSupabaseWithQueues({
      user_media_tags: [attach, detach],
    });

    await expect(createAndAttachTagToMediaMovie(movieId, { name: "Noir" })).resolves.toMatchObject({
      tag: { id: tagId, name: "Noir" },
      userMediaTag: { media_id: movieId, tag_id: tagId },
    });
    await expect(detachTagFromMediaMovie(movieId, tagId)).resolves.toBeUndefined();

    expect(mocks.upsertTag).toHaveBeenCalledWith({ name: "Noir" });
    expect(attach.upsert).toHaveBeenCalledWith(
      {
        media_id: movieId,
        tag_id: tagId,
        user_id: userId,
      },
      { onConflict: "user_id,media_id,tag_id" },
    );
    expect(detach.delete).toHaveBeenCalled();
    expect(detach.eq).toHaveBeenCalledWith("media_id", movieId);
    expect(mocks.createSyncEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "movie.tag.add",
      }),
    );
    expect(mocks.createSyncEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "movie.tag.remove",
      }),
    );
  });

  it("creates, attaches, and detaches show tags without queueing movie sync events", async () => {
    const attach = createQuery({
      data: {
        created_at: "2026-05-01T00:00:00.000Z",
        media_id: showId,
        tag_id: tagId,
        user_id: userId,
      },
      error: null,
    });
    const detach = createQuery({ data: null, error: null });
    createSupabaseWithQueues({
      user_media_tags: [attach, detach],
    });

    await expect(createAndAttachTagToMediaShow(showId, { name: "Drama" })).resolves.toMatchObject({
      tag: { id: tagId, name: "Noir" },
      userMediaTag: { media_id: showId, tag_id: tagId },
    });
    await expect(detachTagFromMediaShow(showId, tagId)).resolves.toBeUndefined();

    expect(attach.upsert).toHaveBeenCalledWith(
      {
        media_id: showId,
        tag_id: tagId,
        user_id: userId,
      },
      { onConflict: "user_id,media_id,tag_id" },
    );
    expect(detach.delete).toHaveBeenCalled();
    expect(detach.eq).toHaveBeenCalledWith("media_id", showId);
    expect(mocks.createSyncEvent).not.toHaveBeenCalled();
  });

  it("removes user_media rows and queues the matching movie removal event", async () => {
    const loadExisting = createQuery({ data: watchedUserMedia, error: null });
    const deleteExisting = createQuery({ data: null, error: null });
    createSupabaseWithQueues({
      user_media: [loadExisting, deleteExisting],
    });

    await expect(removeUserMediaMovie(movieId)).resolves.toBeUndefined();

    expect(loadExisting.select).toHaveBeenCalledWith("*");
    expect(deleteExisting.delete).toHaveBeenCalled();
    expect(deleteExisting.eq).toHaveBeenCalledWith("media_id", movieId);
    expect(mocks.createSyncEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "movie.remove_from_library",
        payload: {
          movieId,
          userMovieId: userMediaId,
        },
      }),
    );
  });
});
