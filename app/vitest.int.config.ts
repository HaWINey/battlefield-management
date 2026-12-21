import { defineConfig } from "vitest/config";
import path from "node:path";

/**
 * Tests d'INTÉGRATION (vraie base Postgres JETABLE, jamais la prod) : fichiers *.int.test.ts.
 * Lancés par scripts/tests-integration.sh (conteneur postgres temporaire + migrations), pas par le build.
 */
export default defineConfig({
  test: {
    environment: "node",
    testTimeout: 30_000,
    include: ["src/**/*.int.test.ts"],
    fileParallelism: false,
  },
  // JSX compilé en mode automatique : une route qui rend un PDF ou une page (.tsx) se charge sans « React is not defined ».
  esbuild: { jsx: "automatic" },
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
});
