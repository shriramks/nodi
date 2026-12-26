import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";

import { AUTH_ROUTE } from "@/lib/auth/paths";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// `getClaims` verifies the token's signature against the project's cached public key, so there is no
// Auth server round trip. A session revoked elsewhere stays valid until its access token expires.
export const getCurrentUser = cache(async (): Promise<{ id: string } | null> => {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getClaims().catch(() => ({ data: null }));

  return data ? { id: data.claims.sub } : null;
});

export async function requireUser() {
  const user = await getCurrentUser();

  if (!user) {
    redirect(AUTH_ROUTE);
  }

  return user;
}
