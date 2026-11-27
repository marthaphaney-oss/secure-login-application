// roles.js — the role rules in ONE place (the server enforces the same rules).
export const ADMIN_ROLES = ["admin", "administrator"]; // can list / delete users
export const MANAGER_ROLES = ["manager", "administrator"]; // can add users
export const PANEL_ROLES = ["admin", "administrator", "manager"]; // can open the panel

export const hasAny = (roles = [], wanted) => wanted.some((r) => roles.includes(r));
