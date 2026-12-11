import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { canUpload, ROLE_LABEL, stagesFor } from "@/lib/roles";
import { logout } from "@/app/login/actions";
import { NavLink } from "@/components/nav-link";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const profile = await requireRole();
  const supabase = await createClient();
  const { count: unread } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("read_at", null);

  const links: { href: string; label: string }[] = [{ href: "/", label: "Dashboard" }];
  if (canUpload(profile.role)) links.push({ href: "/upload", label: "Upload" });
  links.push({ href: "/documents", label: "Documents" });
  if (stagesFor(profile.role).length > 0) links.push({ href: "/approvals", label: "Approvals" });
  links.push({ href: "/reports", label: "Reports" });
  if (profile.role === "admin") {
    links.push({ href: "/audit", label: "Audit trail" });
    links.push({ href: "/admin/users", label: "Users" });
  }

  return (
    <div className="flex min-h-screen flex-col">
      <header className="bg-brand-800 text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <span className="flex h-8 w-8 items-center justify-center rounded bg-white/15 text-sm">DF</span>
            DocFlow
          </Link>
          <nav className="flex flex-1 flex-wrap gap-1">
            {links.map((l) => (
              <NavLink key={l.href} href={l.href}>{l.label}</NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-3 text-sm">
            <Link href="/notifications" className="relative rounded-md px-2 py-1 hover:bg-white/10" aria-label="Notifications">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              {!!unread && (
                <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-500 px-1 text-center text-xs font-semibold">
                  {unread}
                </span>
              )}
            </Link>
            <div className="text-right leading-tight">
              <div>{profile.full_name || profile.email}</div>
              <div className="text-xs text-white/70">{ROLE_LABEL[profile.role]}</div>
            </div>
            <form action={logout}>
              <button className="rounded-md border border-white/30 px-3 py-1 hover:bg-white/10">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8">{children}</main>
    </div>
  );
}
