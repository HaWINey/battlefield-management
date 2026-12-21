import { configDefaults, defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["./vitest.setup.ts"],
    // 20 s : les tests d'images/PDF réels (sharp, pdftoppm, react-pdf) dépassent 5 s quand la machine est
    // chargée (build Docker) → faux échecs qui refusaient l'image au hasard. Un test bloqué échoue toujours.
    testTimeout: 20_000,
    include: ["src/**/*.test.ts"],
    // sharp 0.35 exige Node ≥ 20 (celui du conteneur). L'hôte est en Node 18 : ces tests n'y
    // tournent pas (ils tournent dans le conteneur : docker compose exec crm-app npx vitest run).
    exclude: [...configDefaults.exclude, "src/**/*.int.test.ts", ...(Number(process.versions.node.split(".")[0]) < 20 ? ["src/lib/fiches/plan-png.test.ts", "src/lib/fiches/dossier-pdf.test.ts", "src/lib/fiches/dossier-vues.test.ts", "src/lib/images/heic.test.ts", "src/lib/pdf-images.test.ts", "src/lib/portail/photos.test.ts"] : [])],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
