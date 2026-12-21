/** Aides des actions du registre SST (module neutre : les fichiers "use server" n'exportent que des actions). */
import { headers } from "next/headers";
import { RefusSst } from "./registre";

/** Refus métier → { ok: false, error } ; toute autre erreur remonte à action() (journal + « Erreur inattendue »). */
export function refusOu(e: unknown): { ok: false; error: string } {
  if (e instanceof RefusSst) return { ok: false, error: e.message };
  throw e;
}

/** IP de la requête (comme la signature des soumissions : CF-Connecting-IP, puis X-Forwarded-For). */
export function ipRequete(): string | null {
  try {
    const h = headers();
    return h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  } catch {
    return null;
  }
}
