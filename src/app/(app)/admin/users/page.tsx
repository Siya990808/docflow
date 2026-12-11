import { requireRole } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/ui";
import { dateOnly } from "@/lib/format";
import type { Role } from "@/lib/roles";
import { CreateUserForm, RoleSelect } from "./user-forms";

export default async function UsersPage() {
  const me = await requireRole(["admin"]);
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id, email, full_name, role, created_at").order("created_at");
  const users = (data ?? []) as { id: string; email: string; full_name: string; role: Role; created_at: string }[];

  return (
    <>
      <PageHeader title="Users & roles" subtitle="Roles are enforced in the database on every action." />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card overflow-x-auto p-0 lg:col-span-2">
          <table className="data-table">
            <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Created</th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>{u.full_name || "—"}</td>
                  <td>{u.email}</td>
                  <td>{u.id === me.id ? <span className="text-sm">Admin (you)</span> : <RoleSelect userId={u.id} role={u.role} />}</td>
                  <td>{dateOnly(u.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <CreateUserForm />
      </div>
    </>
  );
}
