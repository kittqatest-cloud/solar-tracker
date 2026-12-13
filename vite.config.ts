import { defineConfig } from "vite";

// GitHub Pages serves the site from /<repo>/; the workflow sets VITE_BASE for that build.
export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  build: { chunkSizeWarningLimit: 1500 },
});
