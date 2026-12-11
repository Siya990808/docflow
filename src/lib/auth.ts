import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/roles";

export type Profile = {
  id: string;
  email: string;
  full_name: string;
  role: Role;
};

/** The signed-in user's profile, read from the database (never from the client). */
export const getProfile = cache(async (): Promise<Profile | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase
    .from("profiles")
    .select("id, email, full_name, role")
    .eq("id", user.id)
    .single();
  return (data as Profile) ?? null;
});

/** For pages: redirect away unless signed in with one of the allowed roles. */
export async function requireRole(allowed?: Role[]): Promise<Profile> {
  const profile = await getProfile();
  if (!profile) redirect("/login");
  if (allowed && !allowed.includes(profile.role)) redirect("/?denied=1");
  return profile;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** For route handlers and server actions: throw 401/403 instead of redirecting. */
export async function assertRole(allowed?: Role[]): Promise<Profile> {
  const profile = await getProfile();
  if (!profile) throw new HttpError(401, "Not signed in");
  if (allowed && !allowed.includes(profile.role)) {
    throw new HttpError(403, "Your role is not allowed to do this");
  }
  return profile;
}
