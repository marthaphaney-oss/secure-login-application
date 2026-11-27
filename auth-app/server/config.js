// config.js — settings that change between your laptop and a real server.
//
// Everything is decided by the NODE_ENV environment variable:
//   NODE_ENV=production  -> strict settings (what a deployed server uses)
//   anything else        -> relaxed settings (what `npm run dev` uses)
export const isProd = process.env.NODE_ENV === "production";

// How long a login lasts (8 hours)
export const SESSION_MS = 8 * 60 * 60 * 1000;

// The login cookie. Each flag closes one door:
//   httpOnly  - JavaScript on the page can't read it (blocks theft via XSS)
//   sameSite  - the browser only sends it for requests from our own site (blocks CSRF)
//   secure    - the browser only sends it over HTTPS (blocks sniffing on Wi-Fi).
//               Off in development, because localhost uses plain http.
//   maxAge    - the browser throws it away after 8 hours, matching the server
export const sessionCookie = {
  httpOnly: true,
  sameSite: "strict",
  secure: isProd,
  maxAge: SESSION_MS,
};

// Same cookie, without maxAge: used to clear it on logout. The browser only
// removes a cookie if the clearing instruction matches how it was set.
export const clearCookieOptions = {
  httpOnly: true,
  sameSite: "strict",
  secure: isProd,
};
