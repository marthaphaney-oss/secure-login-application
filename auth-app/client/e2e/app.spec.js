// app.spec.js — drives a real browser through the whole app.
// Tests run in order and share one account ("eve"), like a real session of use.
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { E2E_DB } from "../playwright.config.js";

// Reuse the server's own packages (so the client needs no extra dependencies)
const serverRequire = createRequire(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../server/package.json"));
const Database = serverRequire("better-sqlite3");
const OTPAuth = serverRequire("otpauth");

const PASSWORD = "correct-horse-1";
const btn = (page, name) => page.getByRole("button", { name, exact: true });
const field = (page, name) => page.getByLabel(name, { exact: true });
const nav = (page, name) => page.getByRole("link", { name, exact: true });

async function signIn(page, username) {
  await field(page, "Username").fill(username);
  await field(page, "Password").fill(PASSWORD);
  await btn(page, "Sign in").click();
}

// Direct database access, to set things up the UI can't (roles, expiry).
function withDb(fn) {
  const db = new Database(E2E_DB);
  try {
    return fn(db);
  } finally {
    db.close();
  }
}
const addRole = (username, role) =>
  withDb((db) =>
    db
      .prepare(
        `INSERT INTO user_roles (user_id, role_id)
         VALUES ((SELECT id FROM users WHERE username = ?), (SELECT id FROM roles WHERE name = ?))`
      )
      .run(username, role)
  );

async function register(page, username) {
  await page.goto("/login");
  await page.getByText("New here? Create an account").click();
  await field(page, "Username").fill(username);
  await field(page, "Password").fill(PASSWORD);
  await field(page, "Confirm password").fill(PASSWORD);
  await btn(page, "Create account").click();
  await expect(page.getByText("Account created")).toBeVisible();
}

test.describe.configure({ mode: "serial" });

let page;
let backupCodes = [];
const errors = [];

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
});
test.afterAll(async () => {
  await page.close();
});

test("registering checks the confirm-password box", async () => {
  await page.goto("/login");
  await page.getByText("New here? Create an account").click();
  await field(page, "Username").fill("zed");
  await field(page, "Password").fill(PASSWORD);
  await field(page, "Confirm password").fill("different-pass-1");
  await btn(page, "Create account").click();
  await expect(page.locator(".alert-error")).toContainText("don't match");

  await field(page, "Confirm password").fill(PASSWORD);
  await btn(page, "Create account").click();
  await expect(page.getByText("Account created")).toBeVisible();
  await expect(btn(page, "Sign in")).toBeVisible();
});

test("theme follows the system, can be toggled, and is remembered", async () => {
  const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
  expect(await theme()).toBe("dark");
  await btn(page, "Switch to light theme").click();
  expect(await theme()).toBe("light");
  await page.reload();
  expect(await theme()).toBe("light");
  await btn(page, "Switch to dark theme").click();
});

test("the eye button shows and hides what you type in a password box", async () => {
  await page.goto("/login");
  const box = field(page, "Password");
  await box.fill("my-secret-pw");
  await expect(box).toHaveAttribute("type", "password");
  await page.getByRole("button", { name: "Show password" }).click();
  await expect(box).toHaveAttribute("type", "text");
  await expect(box).toHaveValue("my-secret-pw");
  await page.getByRole("button", { name: "Hide password" }).click();
  await expect(box).toHaveAttribute("type", "password");
});

test("a plain user has no Admin link and /admin sends them home", async () => {
  await register(page, "gus");
  await signIn(page, "gus");
  await expect(page.getByText("Welcome back, gus")).toBeVisible();
  await expect(page.getByRole("link", { name: "Admin" })).toHaveCount(0);
  await page.goto("/admin");
  await expect(page.getByText("Welcome back, gus")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/");
  await btn(page, "Log out").click();
  await expect(page).toHaveURL(/\/login$/);
});

test("turning on 2FA shows 10 backup codes that survive navigation", async () => {
  await register(page, "eve");
  addRole("eve", "admin");
  addRole("eve", "manager");
  await signIn(page, "eve");
  await expect(page.getByText("Welcome back, eve")).toBeVisible();
  await expect(page.getByRole("link", { name: "Turn on" })).toBeVisible();

  await nav(page, "Security").click();
  // Grab the secret from the setup response, like an authenticator app scanning the QR
  const setup = page.waitForResponse((r) => r.url().endsWith("/api/2fa/setup"));
  await btn(page, "Turn on 2FA").click();
  const { otpauth } = await (await setup).json();
  const code = OTPAuth.URI.parse(otpauth).generate();

  await expect(page.getByAltText("QR code for your authenticator app")).toBeVisible();
  await field(page, "6-digit code from the app").fill(code);
  await btn(page, "Confirm and turn on").click();
  await expect(page.getByRole("heading", { name: "Save your backup codes" })).toBeVisible();

  backupCodes = await page.locator("ul[aria-label='Backup codes'] li").allInnerTexts();
  expect(backupCodes).toHaveLength(10);
  for (const c of backupCodes) expect(c).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);

  const download = page.waitForEvent("download");
  await btn(page, "Download").click();
  expect((await download).suggestedFilename()).toBe("backup-codes.txt");

  // leave and come back: the codes must still be there (they are shown only once)
  await nav(page, "Overview").click();
  await nav(page, "Security").click();
  await expect(page.getByRole("heading", { name: "Save your backup codes" })).toBeVisible();

  await btn(page, "I've saved them").click();
  await page.reload();
  await expect(page.getByText("Backup codes left")).toBeVisible();
  await expect(page.locator(".badge-ok", { hasText: "On" })).toHaveCount(1);
});

test("a wrong password when replacing backup codes shows an error and keeps you signed in", async () => {
  await btn(page, "Replace backup codes").click();
  await field(page, "Your password").fill("wrong-pass-1");
  await field(page, "Authenticator code or backup code").fill(backupCodes[5]);
  await btn(page, "Replace backup codes").click();
  await expect(page.locator(".alert-error")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/security");
});

test("signing in with 2FA: pasted codes keep all digits; a lowercase backup code works", async () => {
  await btn(page, "Log out").click();
  await expect(page).toHaveURL(/\/login$/);
  await signIn(page, "eve");
  await expect(page).toHaveURL(/\/login\/2fa$/);

  // Regression test: a maxLength on the input used to cut pasted codes short
  await field(page, "6-digit code").fill("123 456");
  await expect(field(page, "6-digit code")).toHaveValue("123456");

  await page.getByText("Use a backup code instead").click();
  await field(page, "Backup code").fill(backupCodes[0].toLowerCase());
  await expect(field(page, "Backup code")).toHaveValue(backupCodes[0].replace("-", ""));
  await btn(page, "Verify").click();
  await expect(page.getByText("Welcome back, eve")).toBeVisible();
});

test("admin: add a user, validation errors, confirm-before-delete", async () => {
  await nav(page, "Admin").click();
  await expect(page.locator("li", { hasText: "gus" })).toBeVisible();

  const eveRoles = await page.locator("li", { hasText: "eve" }).locator(".badge").allInnerTexts();
  expect(eveRoles).toEqual(expect.arrayContaining(["inputer", "admin", "manager"]));

  await field(page, "Username").fill("hal");
  await field(page, "Password").fill("short");
  await btn(page, "Add inputer").click();
  await expect(page.locator(".alert-error")).toContainText("8 characters");

  await field(page, "Password").fill("long-enough-pw");
  await btn(page, "Add inputer").click();
  await expect(page.getByText("Added hal.")).toBeVisible();
  await expect(page.locator("li", { hasText: "hal" })).toHaveCount(1);

  // Delete -> dialog -> Esc cancels
  const halRow = page.locator("li", { hasText: "hal" });
  await halRow.getByRole("button", { name: "Delete" }).click();
  await expect(page.locator("dialog h2")).toHaveText("Delete hal?");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(halRow).toHaveCount(1);

  // Delete -> dialog -> confirm
  await halRow.getByRole("button", { name: "Delete" }).click();
  await btn(page, "Delete user").click();
  await expect(page.getByText("Deleted hal.")).toBeVisible();
  await expect(halRow).toHaveCount(0);
});

test("Overview warns when backup codes run low", async () => {
  withDb((db) =>
    db
      .prepare(
        "UPDATE backup_codes SET used_at = 1 WHERE id IN (SELECT id FROM backup_codes WHERE used_at IS NULL LIMIT 7)"
      )
      .run()
  );
  await page.reload();
  await nav(page, "Overview").click();
  await expect(page.locator(".alert-error")).toContainText("2 backup codes left");
});

test("turning 2FA off needs a valid code", async () => {
  await nav(page, "Security").click();
  await btn(page, "Turn off 2FA").click();
  await field(page, "Your password").fill(PASSWORD);
  await field(page, "Authenticator code or backup code").fill("ZZZZZ-ZZZZZ");
  await btn(page, "Turn off 2FA").click();
  await expect(page.locator(".alert-error")).toBeVisible();
  await expect(page.locator(".badge-ok")).toHaveCount(1); // still on

  await field(page, "Authenticator code or backup code").fill(backupCodes[9]);
  await btn(page, "Turn off 2FA").click();
  await expect(page.getByText("2FA is off.")).toBeVisible();
  await expect(btn(page, "Turn on 2FA")).toBeVisible();
});

test("nothing scrolls sideways on a phone-sized screen", async () => {
  await page.setViewportSize({ width: 390, height: 780 });
  for (const url of ["/", "/security", "/admin"]) {
    await page.goto(url);
    await expect(page.locator("h1")).toBeVisible();
    const spills = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(spills, `${url} scrolls sideways`).toBe(false);
  }
  await btn(page, "Log out").click();
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
  await page.setViewportSize({ width: 1280, height: 800 });
});

test("when the session disappears, the next request returns you to /login", async () => {
  await signIn(page, "eve");
  await expect(page.getByText("Welcome back, eve")).toBeVisible();
  await nav(page, "Admin").click();
  await expect(page.locator("li", { hasText: "eve" })).toBeVisible();

  withDb((db) => db.prepare("DELETE FROM sessions").run()); // as if it expired
  await btn(page, "Refresh").click();
  await expect(page).toHaveURL(/\/login$/);
});

test("the browser reported no JavaScript errors", () => {
  expect(errors).toEqual([]);
});
