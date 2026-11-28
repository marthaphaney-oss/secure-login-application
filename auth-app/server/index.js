import "dotenv/config";
import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import routes from "./routes.js";
import { startCleanup } from "./auth.js";
import { notFound, errorHandler } from "./http.js";
import { isProd } from "./config.js";
import { seedAdmin, seedDemo } from "./seed.js";
import { startBackupScheduler } from "./backup.js";
import adminRoutes from "./adminRoutes.js";
import recordRoutes from "./recordRoutes.js";
import keyRoutes from "./keyRoutes.js";
import { findClientBuild, serveClient } from "./web.js";

const app = express();

// Behind a reverse proxy (nginx, Render, Railway, Cloudflare...) every request
// appears to come from the PROXY's address, so the rate limiters below would
// treat all visitors as one person. TRUST_PROXY=1 tells Express to read the real
// address from the proxy's X-Forwarded-For header. Leave it unset when the
// server is exposed directly: trusting that header from strangers lets them fake
// their address and dodge the limits.
if (process.env.TRUST_PROXY) app.set("trust proxy", Number(process.env.TRUST_PROXY));

// helmet adds security headers (no sniffing of content types, no framing,
// HSTS on https...) and removes the "X-Powered-By: Express" giveaway.
// If a built client exists, its inline theme script is allowed by hash (see web.js)
const client = findClientBuild();
app.use(
  helmet({
    contentSecurityPolicy: client
      ? { directives: { "script-src": ["'self'", ...client.hashes] } }
      : undefined, // no client build (API only): helmet's strict defaults
  })
);

// A few routes legitimately receive bigger bodies (uploading a backup file to
// restore, or a PGP public key). These parsers run FIRST; the global small one
// below skips any request that has already been parsed.
app.use("/api/admin/restore", express.json({ limit: "5mb" }));
app.use("/api/keys", express.json({ limit: "200kb" }));
app.use(express.json({ limit: "10kb" })); // auth bodies are tiny; refuse big ones
app.use(cookieParser());

// Rate limit login endpoints
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.LOGIN_RATE_LIMIT) || 10, // tests raise this; real use keeps 10
  message: { error: "Too many attempts, try later." },
});
app.use("/api/login", loginLimiter);

// Sign-up is limited too, otherwise a script could create thousands of accounts
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: Number(process.env.REGISTER_RATE_LIMIT) || 10, // per IP, per hour
  message: { error: "Too many sign-ups from this address, try later." },
});
app.use("/api/register", registerLimiter);

app.use("/api/admin", adminRoutes);
app.use("/api/records", recordRoutes);
app.use("/api/keys", keyRoutes);
app.use("/api", routes);

// Order matters: these two go AFTER all routes.
app.use("/api", notFound);
if (client) serveClient(app); // after the API, so /api/... never falls into index.html
app.use(errorHandler);

startCleanup(); // purge expired sessions now and hourly
await seedAdmin(); // demo admin from ADMIN_USERNAME / ADMIN_PASSWORD, if set
await seedDemo(); // one demo user per role + sample records, if SEED_DEMO_PASSWORD is set
startBackupScheduler(); // automatic backups, following the settings

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`Auth server on http://localhost:${PORT}`);
  if (isProd && !process.env.TRUST_PROXY)
    console.log("Note: TRUST_PROXY is not set. Behind a proxy, set it to 1 so rate limits see real IPs.");
});
