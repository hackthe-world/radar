import { defineConfig } from "astro/config";
import { fileURLToPath } from "node:url";

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
  root: path("./web/"),
  srcDir: path("./web/src/"),
  outDir: path("./frontend/"),
  publicDir: path("./web/public/"),
  site: "https://radar.hackthe.world",
  build: { format: "file" },
});
