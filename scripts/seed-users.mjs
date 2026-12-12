// Creates (or resets) one test login per role.
// Usage: node --env-file=.env.local scripts/seed-users.mjs
// Passwords are generated randomly and written to test-logins.local.md,
// which is git-ignored. Nothing secret is printed or committed.
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.local first.");
  process.exit(1);
}
const domain = process.env.SEED_EMAIL_DOMAIN || "docflow.test";

const USERS = [
  { role: "admin", full_name: "Alex Admin" },
  { role: "reviewer", full_name: "Riley Reviewer" },
  { role: "manager", full_name: "Morgan Manager" },
  { role: "finance", full_name: "Frankie Finance" },
  // A second Finance user, so a document uploaded by Finance can still get its
  // final approval without breaking separation of duties.
  { role: "finance", full_name: "Farah Finance", login: "finance2" },
  { role: "viewer", full_name: "Vic Viewer" },
];

const password = () => `Df-${randomBytes(9).toString("base64url")}9a`;

const admin = createClient(url, key, { auth: { persistSession: false } });
const { data: existing } = await admin.auth.admin.listUsers({ perPage: 1000 });
const lines = ["# DocFlow test logins (git-ignored — do not commit)", "", "| Role | Email | Password |", "|---|---|---|"];

for (const u of USERS) {
  const email = `${u.login ?? u.role}@${domain}`;
  const pw = password();
  const found = existing?.users.find((x) => x.email === email);
  let id = found?.id;
  if (found) {
    const { error } = await admin.auth.admin.updateUserById(found.id, { password: pw, email_confirm: true });
    if (error) throw error;
  } else {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: pw,
      email_confirm: true,
      user_metadata: { full_name: u.full_name },
    });
    if (error) throw error;
    id = data.user.id;
  }
  const { error: pErr } = await admin.from("profiles").update({ role: u.role, full_name: u.full_name }).eq("id", id);
  if (pErr) throw pErr;
  lines.push(`| ${u.role} | ${email} | ${pw} |`);
  console.log(`ready: ${email} (${u.role})`);
}

writeFileSync("test-logins.local.md", lines.join("\n") + "\n");
console.log("Passwords written to test-logins.local.md");
