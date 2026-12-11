"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertRole, HttpError } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ROLES } from "@/lib/roles";
import { errorMessage } from "@/lib/format";

export type AdminResult = { ok?: boolean; error?: string };

const createSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  full_name: z.string().trim().min(1).max(120),
  role: z.enum(ROLES),
  password: z
    .string()
    .min(10, "Password must be at least 10 characters")
    .max(72)
    .regex(/[A-Z]/, "Password needs an uppercase letter")
    .regex(/[a-z]/, "Password needs a lowercase letter")
    .regex(/[0-9]/, "Password needs a number"),
});

export async function createUser(_prev: AdminResult, formData: FormData): Promise<AdminResult> {
  try {
    const me = await assertRole(["admin"]);
    const parsed = createSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
    const { email, full_name, role, password } = parsed.data;

    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name },
    });
    if (error || !data.user) return { error: error?.message ?? "Could not create user" };

    // The signup trigger created a viewer profile; set the chosen role.
    await admin.from("profiles").update({ role, full_name }).eq("id", data.user.id);
    await admin.from("audit_log").insert({
      actor_id: me.id,
      action: "user_created",
      details: { user_id: data.user.id, email, role },
    });
    revalidatePath("/admin/users");
    return { ok: true };
  } catch (e) {
    if (e instanceof HttpError) return { error: e.message };
    return { error: errorMessage(e) };
  }
}

export async function changeRole(userId: string, role: string): Promise<AdminResult> {
  try {
    await assertRole(["admin"]);
    const r = z.enum(ROLES).parse(role);
    const supabase = await createClient();
    // set_user_role re-checks that the caller is an admin in the database.
    const { error } = await supabase.rpc("set_user_role", { p_user: userId, p_role: r });
    if (error) return { error: error.message };
    revalidatePath("/admin/users");
    return { ok: true };
  } catch (e) {
    if (e instanceof HttpError) return { error: e.message };
    return { error: errorMessage(e) };
  }
}
