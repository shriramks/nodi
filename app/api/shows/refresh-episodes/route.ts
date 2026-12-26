import { NextResponse, type NextRequest } from "next/server";

import { getCurrentUser } from "@/lib/auth/server";
import { isAppError } from "@/lib/errors";
import { checkRateLimit, rateLimitResponse, requestRateLimitKey } from "@/lib/rate-limit";
import { refreshTrackedShows } from "@/lib/show/refresh-tracked-shows";

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const user = await getCurrentUser();

    if (!user) {
      return NextResponse.json({ error: "Authentication is required." }, { status: 401 });
    }

    const retryAfter = checkRateLimit({
      key: requestRateLimitKey(request, "show-refresh", user.id),
      limit: 30,
      windowMs: 10 * 60 * 1000,
    });

    if (retryAfter) {
      return rateLimitResponse(retryAfter);
    }

    return NextResponse.json(await refreshTrackedShows());
  } catch (error) {
    if (isAppError(error)) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

    return NextResponse.json({ error: "Failed to check for new episodes." }, { status: 500 });
  }
}
