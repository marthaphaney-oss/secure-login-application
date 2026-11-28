// roles.js — the role rules in ONE place (the server enforces the same rules).
export const ADMIN_ROLES = ["admin", "administrator"]; // can list / delete users
export const MANAGER_ROLES = ["manager", "administrator"]; // can add users
export const PANEL_ROLES = ["admin", "administrator", "manager"]; // can open the Admin page
export const DASHBOARD_ROLES = ["administrator"]; // the Admin Dashboard (reports, backups, audit...)
export const SEE_ALL_RECORDS = ["manager", "admin", "administrator"];
export const DELETE_RECORDS = ["admin", "administrator"];
export const EDIT_ANY_RECORD = ["manager", "administrator"];

export const hasAny = (roles = [], wanted) => wanted.some((r) => roles.includes(r));

// What each role can do (shown on the Overview page to demonstrate authorization)
export const CAPABILITIES = {
  inputer: ["Add records", "See and edit your own records", "Upload your public PGP key"],
  manager: ["See and edit all records", "Add new inputer accounts"],
  admin: ["See all records and delete records", "See the list of users and delete inputer accounts"],
  administrator: [
    "Everything above",
    "Admin Dashboard: reports (hashes, salts, pepper), audit trail, backups and restore, settings",
    "Change other users' roles",
  ],
};
