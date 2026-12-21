/** Formes renvoyées par /api/chat (miroir de lib/chat/service.ts, sans dépendance serveur). */

export interface Utilisateur {
  id: string;
  name: string;
  role: string;
}

export interface Canal {
  id: string;
  type: "CANAL" | "PRIVE";
  nom: string | null;
  sujet: string | null;
  membres: string[];
  sourdine: boolean;
  nonLus: number;
  mentions: number;
  dernierMessageLe: string | null;
  general: boolean;
  creeParId: string | null;
}

export interface Etat {
  moi: string;
  bureau: boolean;
  admin: boolean;
  utilisateurs: Utilisateur[];
  canaux: Canal[];
  total: number;
}

export interface Message {
  id: string;
  canalId: string;
  auteur: { id: string; name: string } | null;
  texte: string;
  parentId: string | null;
  nbReponses: number;
  derniereReponseLe: string | null;
  modifie: boolean;
  supprime: boolean;
  createdAt: string;
  pj: { id: string; nom: string; type: string | null; taille: number | null }[];
  reactions: { emoji: string; userIds: string[] }[];
}

export async function api<T = unknown>(chemin: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const r = await fetch(`/api/chat/${chemin}`, {
    ...init,
    cache: "no-store",
    headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as { error?: string }).error ?? `Erreur ${r.status}`);
  return d as T;
}

/** Nom affiché d'une conversation : « # nom » pour un canal, les autres personnes pour un privé. */
export function nomConversation(c: Canal, moi: string, noms: Map<string, string>) {
  if (c.type === "CANAL") return c.nom ?? "canal";
  const autres = c.membres.filter((id) => id !== moi).map((id) => noms.get(id) ?? "Ancien compte");
  return autres.join(", ") || "Moi";
}
