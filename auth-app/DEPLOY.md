# Deploying to Render (free)

One Render "Web Service" runs everything: it builds the React client, and the
Express server serves it together with the API, so the site has a single address.

**Free-tier behaviour to expect:** the service sleeps after 15 minutes without
visitors (first load takes about a minute), and the database file is wiped on
every restart or redeploy. That is why `ADMIN_USERNAME` / `ADMIN_PASSWORD` exist:
the admin account is recreated on each start. Other accounts, and 2FA setups,
disappear when the service restarts.

## Steps
1. Push the project to GitHub (without `.env`, `auth.db`, `node_modules`).
2. On render.com: **New > Web Service**, connect the repository.
3. Settings:
   - **Runtime:** Node
   - **Root Directory:** leave empty if `client/` and `server/` are at the top of
     the repo. If they are inside a folder (for example `auth-app/`), put that folder name.
   - **Build Command:**
     `npm install --include=dev --prefix client && npm run build --prefix client && npm install --prefix server`
   - **Start Command:** `npm start --prefix server`
   - **Instance type:** Free
4. **Environment variables** (Advanced > Add Environment Variable):

   | Name | Value |
   |---|---|
   | `NODE_VERSION` | `22` |
   | `NODE_ENV` | `production` |
   | `TRUST_PROXY` | `1` |
   | `PEPPER` | a long random string (see below) |
   | `TOTP_ENC_KEY` | a different long random string |
   | `ADMIN_USERNAME` | e.g. `admin` |
   | `ADMIN_PASSWORD` | a strong password (8+ characters) |
   | `SEED_DEMO_PASSWORD` | a password for the four demo users (one per role) |
   | `SHOW_PEPPER` | `true` only while demonstrating the pepper to your lecturer, then remove it |

   Make each random string with:
   `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
5. **Create Web Service.** When the log says `Auth server on ...`, open the
   `https://<name>.onrender.com` link and sign in as the admin.

## Before presenting
Open the link a few minutes early so the service is awake.

## What happens on restart (free tier)
Everything is rebuilt from the settings above: the admin, the four demo users
(demo_inputer, demo_manager, demo_admin, demo_administrator) and five sample
records. Backups stored on the server, other accounts, the audit trail and the
deleted-users list are lost. To keep a backup: Admin dashboard > Backup and
restore > Download, and later "Restore from a file".
