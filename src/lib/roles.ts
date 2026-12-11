export const ROLES = ["admin", "reviewer", "manager", "finance", "viewer"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Admin",
  reviewer: "Reviewer",
  manager: "Manager",
  finance: "Finance",
  viewer: "Viewer",
};

/** Mirrors public.stage_roles() in the database (the database is authoritative). */
export const STAGE_ROLES: Record<1 | 2 | 3, Role[]> = {
  1: ["reviewer", "admin"],
  2: ["manager", "admin"],
  3: ["finance", "admin"],
};

export const STAGE_LABEL: Record<number, string> = {
  1: "Approval 1 · Reviewer",
  2: "Approval 2 · Manager",
  3: "Approval 3 · Finance / Admin",
};

export function canUpload(role: Role) {
  return role !== "viewer";
}

export function stagesFor(role: Role): (1 | 2 | 3)[] {
  return ([1, 2, 3] as const).filter((s) => STAGE_ROLES[s].includes(role));
}

export function canApproveStage(role: Role, stage: number) {
  return stage >= 1 && stage <= 3 && STAGE_ROLES[stage as 1 | 2 | 3].includes(role);
}
