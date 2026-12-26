"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Checks followed shows for new episodes after the page shows, then redraws if any were checked. */
export function NewEpisodeCheck() {
  const router = useRouter();

  useEffect(() => {
    let active = true;

    fetch("/api/shows/refresh-episodes", { method: "POST" })
      .then((response) => (response.ok ? response.json() : null))
      .then((result: { refreshed: number } | null) => {
        if (active && result && result.refreshed > 0) router.refresh();
      })
      // The page already shows what is stored; the next visit tries again.
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [router]);

  return null;
}
