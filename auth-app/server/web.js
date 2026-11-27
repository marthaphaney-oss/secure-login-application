// web.js — serve the built React app (client/dist) from the same server.
//
// One server, one address: the browser loads the page AND calls /api on the
// same origin, so the SameSite=Strict login cookie just works.
// If client/dist doesn't exist (normal development), none of this is active.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";

const here = path.dirname(fileURLToPath(import.meta.url));
// CLIENT_DIST lets tests point at a fake build
const dist = process.env.CLIENT_DIST || path.join(here, "..", "client", "dist");
const indexFile = path.join(dist, "index.html");

// Returns null when there is no build, otherwise info about it.
export function findClientBuild() {
  if (!fs.existsSync(indexFile)) return null;
  const html = fs.readFileSync(indexFile, "utf8");

  // helmet's Content-Security-Policy forbids inline <script> blocks, which is
  // exactly what protects us from injected scripts. Our page has ONE inline
  // script (the theme picker). Instead of weakening the policy, we allow just
  // that script by its hash: the browser runs an inline script only if its
  // SHA-256 matches, so any other injected script is still blocked.
  const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]+?)<\/script>/g)];
  const hashes = inline.map(
    (m) => `'sha256-${crypto.createHash("sha256").update(m[1]).digest("base64")}'`
  );
  return { hashes };
}

// Add the static files + "any other page goes to index.html" (so a refresh on
// /security still loads the React app, and React Router shows the right page).
export function serveClient(app) {
  // Vite puts a content hash in asset file names, so they can be cached "forever"
  app.use("/assets", express.static(path.join(dist, "assets"), { immutable: true, maxAge: "1y" }));
  // A missing asset must be a real 404, never index.html pretending to be a script
  app.get("/assets/*", (_req, res) => res.sendStatus(404));
  app.use(express.static(dist, { index: false }));
  app.get("*", (_req, res) => {
    res.set("Cache-Control", "no-cache"); // always pick up the newest build
    res.sendFile(indexFile);
  });
}
