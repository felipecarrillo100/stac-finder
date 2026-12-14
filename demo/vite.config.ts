import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
import react from "@vitejs/plugin-react";
import {defineConfig} from "vite";

const here = fileURLToPath(new URL(".", import.meta.url));
const repo = resolve(here, "..");

// The STAC explorer: React + MUI around a LuciadRIA map. It imports stac-finder from its sources (src/), so every
// change to the library shows at once. LuciadRIA is a dev dependency of the demo only: stac-finder does not use it.
export default defineConfig({
    root: here,
    plugins: [react()],
    resolve: {alias: [{find: "stac-finder/toolkit", replacement: resolve(repo, "src/toolkit.ts")}, {find: /^stac-finder$/, replacement: resolve(repo, "src/index.ts")}], dedupe: ["@luciad/ria", "react", "react-dom"]},
    server: {port: 5310, strictPort: true, fs: {allow: [repo]}},
    // Local fixtures (a static catalog) for offline tries.
    publicDir: resolve(here, "public"),
    // Vite 8 transforms with Oxc and optimises dependencies with Rolldown: one target for the build is enough.
    build: {outDir: resolve(here, "dist"), target: "es2022"},
});
