"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { changeRole, createUser, type AdminResult } from "./actions";
import { ROLE_LABEL, ROLES, type Role } from "@/lib/roles";
import { Alert } from "@/components/ui";

export function RoleSelect({ userId, role }: { userId: string; role: Role }) {
  const [value, setValue] = useState(role);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <select
        className="input py-1"
        value={value}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value as Role;
          const prev = value;
          setValue(next);
          setError(null);
          start(async () => {
            const res = await changeRole(userId, next);
            if (res.error) {
              setValue(prev);
              setError(res.error);
            }
          });
        }}
      >
        {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
      </select>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

export function CreateUserForm() {
  const [state, action, pending] = useActionState<AdminResult, FormData>(createUser, {});
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);
  return (
    <form ref={formRef} action={action} className="card space-y-3 self-start">
      <h2 className="font-semibold">Create user</h2>
      <div>
        <label className="label" htmlFor="full_name">Full name</label>
        <input id="full_name" name="full_name" className="input" required />
      </div>
      <div>
        <label className="label" htmlFor="new-email">Email</label>
        <input id="new-email" name="email" type="email" className="input" required />
      </div>
      <div>
        <label className="label" htmlFor="role">Role</label>
        <select id="role" name="role" className="input" defaultValue="viewer">
          {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </select>
      </div>
      <div>
        <label className="label" htmlFor="new-password">Temporary password</label>
        <input id="new-password" name="password" type="password" autoComplete="new-password" className="input" required minLength={10} />
        <p className="mt-1 text-xs text-gray-500">At least 10 characters with upper, lower case and a number.</p>
      </div>
      {state.error && <Alert kind="error">{state.error}</Alert>}
      {state.ok && <Alert kind="success">User created.</Alert>}
      <button className="btn-primary w-full" disabled={pending}>{pending ? "Creating…" : "Create user"}</button>
    </form>
  );
}
