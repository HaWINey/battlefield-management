import { traiterApi } from "@/lib/api-publique/rest";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Outils disponibles pour la clé (nom, description, schéma des paramètres) : lib/api-publique/rest.ts. */
export function GET(req: Request) {
  return traiterApi(req, { type: "outils" });
}
