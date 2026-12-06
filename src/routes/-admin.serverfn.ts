import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Server-side admin authorization.
 *
 * The browser attaches the current Supabase access token to server-function
 * calls via the global `attachSupabaseAuth` middleware. This handler validates
 * that token, then checks `user_roles` on the server. RLS remains the
 * authoritative guard for every row-level query; this adds a server-side gate
 * so the dashboard never relies on the client-side route guard alone.
 */
export const verifyAdminAccess = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId);

    if (error) {
      return { isAdmin: false, error: "role_lookup_failed" as const };
    }

    return {
      isAdmin: (data ?? []).some((row) => row.role === "admin"),
      error: null,
    };
  });
