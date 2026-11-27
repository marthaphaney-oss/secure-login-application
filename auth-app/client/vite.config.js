import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// API_URL lets the browser tests point the dev proxy at their own test server.
// Normal `npm run dev` is unchanged: it still talks to port 4000.
const api = process.env.API_URL || "http://localhost:4000";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": api,
    },
  },
});
