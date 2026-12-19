import { defineConfig } from "vite";
import { resolve } from "node:path";

// dist/index.html is the verbatim original page (public/index.html, copied
// as-is with the rest of public/). Our study build ships as /legacy.html.
export default defineConfig({
  build: {
    rollupOptions: {
      input: { legacy: resolve(__dirname, "legacy.html") },
    },
  },
});
