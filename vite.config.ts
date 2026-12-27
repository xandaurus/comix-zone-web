import { defineConfig } from "vite";

export default defineConfig({
  // Relative asset URLs work from a local folder and from GitHub Pages subpaths.
  base: "./",
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
});
