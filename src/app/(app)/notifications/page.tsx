import Link from "next/link";
import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { dateTime } from "@/lib/format";
import { MarkReadButton } from "./mark-read";

export default async function NotificationsPage() {
  await requireRole();
  const supabase = await createClient();
  const { data } = await supabase
    .from("notifications")
    .select("id, document_id, message, read_at, created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  const items = data ?? [];
  const unread = items.filter((n) => !n.read_at).length;

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle={`${unread} unread`}
        actions={unread > 0 && <MarkReadButton />}
      />
      <div className="card divide-y divide-gray-100 p-0">
        {items.length === 0 && <p className="p-6 text-center text-sm text-gray-500">No notifications yet.</p>}
        {items.map((n) => (
          <div key={n.id} className={`flex items-start gap-3 px-5 py-3 ${n.read_at ? "" : "bg-brand-50"}`}>
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${n.read_at ? "bg-transparent" : "bg-brand-600"}`} />
            <div className="flex-1">
              <p className="text-sm">{n.message}</p>
              <p className="text-xs text-gray-500">{dateTime(n.created_at)}</p>
            </div>
            {n.document_id && (
              <Link href={`/documents/${n.document_id}`} className="text-sm text-brand-600 hover:underline">Open</Link>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
