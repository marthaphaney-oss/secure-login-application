// dashboard.spec.js — the lecturer's checklist, in a real browser:
// roles and authorization, reports (hash/salt/pepper), audit trail, deleted
// users, backup + restore, PGP keys and encrypted backups, settings.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const serverRequire = createRequire(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../server/package.json"));
const openpgp = serverRequire("openpgp");

const PASSWORD = "correct-horse-1";
const btn = (page, name) => page.getByRole("button", { name, exact: true });
const field = (page, name) => page.getByLabel(name, { exact: true });
const nav = (page, name) => page.getByRole("link", { name, exact: true });

test.describe.configure({ mode: "serial" });

let page;
const errors = [];

async function signInAs(username) {
  await page.context().clearCookies();
  await page.goto("/login");
  await field(page, "Username").fill(username);
  await field(page, "Password").fill(PASSWORD);
  await btn(page, "Sign in").click();
  await expect(page.getByText(`Welcome back, ${username}`)).toBeVisible();
}

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
});
test.afterAll(async () => page.close());

test("authorization: each role sees different menus and capabilities", async () => {
  await signInAs("demo_inputer");
  await expect(nav(page, "Records")).toBeVisible();
  await expect(page.getByRole("link", { name: "Admin" })).toHaveCount(0);
  await expect(page.getByText("Add records")).toBeVisible();
  // an inputer sees only their own records, and has no delete buttons
  await nav(page, "Records").click();
  await expect(page.getByRole("heading", { name: "Your records" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0);

  await signInAs("demo_manager");
  await expect(nav(page, "Admin")).toBeVisible();
  await expect(nav(page, "Admin dashboard")).toHaveCount(0);
  await page.goto("/dashboard"); // typing the URL does not help
  await expect(page.getByText("Welcome back, demo_manager")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/");

  await signInAs("demo_admin");
  await nav(page, "Records").click();
  await expect(page.getByRole("heading", { name: "All records" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete" }).first()).toBeVisible();
});

test("records: add, edit and delete", async () => {
  await signInAs("demo_administrator");
  await nav(page, "Records").click();
  await field(page, "Title").first().fill("Quarterly stock check");
  await page.getByLabel("Details").first().fill("Counted twice.");
  await btn(page, "Add record").click();
  await expect(page.getByText("Record added.")).toBeVisible();
  const row = page.locator("li", { hasText: "Quarterly stock check" });
  await row.getByRole("button", { name: "Edit" }).click();
  const editForm = page.locator("li form"); // the row turns into a form while editing
  await editForm.getByLabel("Title").fill("Quarterly stock check (final)");
  await editForm.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Record updated.")).toBeVisible();
  const edited = page.locator("li", { hasText: "Quarterly stock check (final)" });
  await edited.getByRole("button", { name: "Delete" }).click();
  await btn(page, "Delete record").click();
  await expect(page.getByText(/Deleted "Quarterly stock check \(final\)"/)).toBeVisible();
});

test("dashboard: system status shows the current state", async () => {
  await nav(page, "Admin dashboard").click();
  await expect(page.getByRole("heading", { name: "System status" })).toBeVisible();
  await expect(page.locator(".dash")).toBeVisible();
  await expect(page.getByText(/Intact/)).toBeVisible();
  await expect(page.locator(".stat-label", { hasText: "Records" })).toBeVisible();
});

test("reports: users with salt and hash, pepper hidden, live salting demo", async () => {
  await nav(page, "Reports").click();
  const row = page.locator("tr", { hasText: "demo_inputer" });
  await expect(row).toBeVisible();
  const cells = await row.locator("td").allInnerTexts();
  expect(cells[2].length).toBeGreaterThan(15); // salt
  expect(cells[3].length).toBeGreaterThan(30); // hash
  await expect(page.getByText(/Hidden\. Fingerprint/)).toBeVisible();

  await field(page, "Demo password").fill("classroom-demo-1");
  await btn(page, "Hash it twice").click();
  await expect(page.getByText("Salts differ: true. Hashes differ: true.")).toBeVisible();
  await expect(page.getByText(/Pepper applied: HMAC-SHA256/)).toBeVisible();
});

test("users: change roles, add a user, delete it, and see it in the deleted-users audit", async () => {
  await nav(page, "Users and roles").click();
  await field(page, "Username").fill("kofi_temp");
  await field(page, "Password").fill("long-enough-pw");
  await btn(page, "Add user").click();
  await expect(page.getByText("Added kofi_temp.")).toBeVisible();

  const row = page.locator("li", { hasText: "kofi_temp" });
  await row.getByLabel("manager").check();
  await row.getByRole("button", { name: "Save roles" }).click();
  await expect(page.getByText("Roles of kofi_temp are now: inputer, manager.")).toBeVisible();

  // a manager can't be deleted until the extra role is removed
  await page.locator("li", { hasText: "kofi_temp" }).getByLabel("manager").uncheck();
  await page.locator("li", { hasText: "kofi_temp" }).getByRole("button", { name: "Save roles" }).click();
  await expect(page.getByText("Roles of kofi_temp are now: inputer.")).toBeVisible();

  await page.locator("li", { hasText: "kofi_temp" }).getByRole("button", { name: "Delete" }).click();
  await btn(page, "Delete user").click();
  await expect(page.getByText(/Deleted kofi_temp/)).toBeVisible();
  await expect(page.locator("tr", { hasText: "kofi_temp" })).toContainText("demo_administrator");
  // you cannot edit your own roles
  await expect(page.locator("li", { hasText: "demo_administrator" }).getByRole("button", { name: "Save roles" })).toHaveCount(0);
});

let privateKey;
test("public keys: upload a public key; private keys are refused", async () => {
  const pair = await openpgp.generateKey({ type: "ecc", curve: "curve25519", userIDs: [{ name: "Lecturer", email: "lecturer@example.com" }], format: "armored" });
  privateKey = pair.privateKey;

  await nav(page, "Back to the app").click();
  await nav(page, "Public keys").click();
  await page.getByLabel("Or paste it").fill(pair.privateKey);
  await btn(page, "Upload key").click();
  await expect(page.locator(".alert-error")).toContainText("PRIVATE");

  await page.getByLabel("Or paste it").fill(pair.publicKey);
  await btn(page, "Upload key").click();
  await expect(page.getByText(/Key uploaded\. Fingerprint/)).toBeVisible();
  await expect(page.locator("li", { hasText: "demo_administrator" })).toContainText("Lecturer");
});

test("backup and restore: roles come back, data stays; encrypted download opens only with the private key", async () => {
  // Set a known state: kofi2 is an admin, then back up ("1 October")
  await nav(page, "Admin dashboard").click();
  await nav(page, "Users and roles").click();
  await field(page, "Username").fill("ama_demo");
  await field(page, "Password").fill("long-enough-pw");
  await btn(page, "Add user").click();
  await page.locator("li", { hasText: "ama_demo" }).getByLabel("admin", { exact: true }).check();
  await page.locator("li", { hasText: "ama_demo" }).getByRole("button", { name: "Save roles" }).click();
  await expect(page.getByText("Roles of ama_demo are now: inputer, admin.")).toBeVisible();

  await nav(page, "Backup and restore").click();
  await btn(page, "Create backup").click();
  await expect(page.getByText(/Backup #\d+ created/)).toBeVisible();

  // "2 October": her role is changed
  await nav(page, "Users and roles").click();
  await page.locator("li", { hasText: "ama_demo" }).getByLabel("admin", { exact: true }).uncheck();
  await page.locator("li", { hasText: "ama_demo" }).getByRole("button", { name: "Save roles" }).click();
  await expect(page.getByText("Roles of ama_demo are now: inputer.")).toBeVisible();

  // Encrypted download of the newest backup
  await nav(page, "Backup and restore").click();
  const option = page.locator("#enc-key option", { hasText: "demo_administrator" });
  await page.locator("#enc-key").selectOption(await option.getAttribute("value"));
  const download = page.waitForEvent("download");
  await page.locator("tbody tr").first().getByRole("button", { name: "Download" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.json\.asc$/);
  const armored = fs.readFileSync(await file.path(), "utf8");
  expect(armored).toContain("BEGIN PGP MESSAGE");
  expect(armored).not.toContain("demo_inputer");
  const opened = await openpgp.decrypt({
    message: await openpgp.readMessage({ armoredMessage: armored }),
    decryptionKeys: await openpgp.readPrivateKey({ armoredKey: privateKey }),
  });
  expect(JSON.parse(opened.data).users.some((u) => u.username === "ama_demo")).toBe(true);

  // Restore the first backup that has ama_demo as admin (the oldest "manual" with her): pick the row below the top
  await page.locator("tbody tr").filter({ hasText: "manual" }).last().getByRole("button", { name: "Restore" }).click();
  await expect(page.locator("dialog[open] h2")).toContainText("Restore backup");
  await page.locator("dialog[open]").getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.getByText("Restore finished.")).toBeVisible();
  await expect(page.getByText("Safety backup of the state before restoring")).toBeVisible();

  await nav(page, "Users and roles").click();
  await expect(page.locator("li", { hasText: "ama_demo" }).getByLabel("admin", { exact: true })).toBeChecked();
});

test("audit trail: entries exist and the integrity check passes", async () => {
  await nav(page, "Audit trail").click();
  await expect(page.locator("tr", { hasText: "backup_restored" })).toBeVisible();
  await expect(page.locator("tr", { hasText: "report_viewed" }).first()).toBeVisible();
  await expect(page.locator("tr", { hasText: "roles_changed" }).first()).toBeVisible();
  await btn(page, "Verify integrity").click();
  await expect(page.getByText(/Intact: \d+ entries checked/)).toBeVisible();
});

test("settings: change a value and see it saved", async () => {
  await nav(page, "Settings").click();
  await field(page, "Lockout length (minutes)").fill("20");
  await btn(page, "Save settings").click();
  await expect(page.getByText(/Settings saved/)).toBeVisible();
  await page.reload();
  await expect(field(page, "Lockout length (minutes)")).toHaveValue("20");
});

test("dashboard pages do not scroll sideways on a phone", async () => {
  await page.setViewportSize({ width: 390, height: 780 });
  for (const url of ["/dashboard", "/dashboard/reports", "/dashboard/users", "/dashboard/backups", "/dashboard/audit", "/dashboard/settings", "/records", "/keys"]) {
    await page.goto(url);
    await expect(page.locator("h1")).toBeVisible();
    const spills = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(spills, `${url} scrolls sideways`).toBe(false);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
});

test("no JavaScript errors in the browser", () => {
  expect(errors).toEqual([]);
});
