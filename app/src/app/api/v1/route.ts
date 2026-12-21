import { baseUrl } from "@/lib/mcp/oauth";
import { indexApi } from "@/lib/api-publique/rest";

export const dynamic = "force-dynamic";

/** Index public de l'API REST (version, liens, limites) : aucune donnée, aucune clé requise. */
export function GET() {
  return indexApi(baseUrl());
}
