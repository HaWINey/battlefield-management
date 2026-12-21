/**
 * Calculs purs pour les outils MCP ChatbotX (lib/mcp/outils-chatbot.ts) :
 * comptes de messages entrants/sortants par canal et délai de première réponse,
 * à partir des messages renvoyés par l'API publique ChatbotX (/api/v1/conversations/{id}/messages).
 */

export interface MessageCbx {
  createdAt: string;
  messageType: "incoming" | "outgoing" | "activity" | string;
  /** bot | contact | system | user (humain) | api */
  senderType: string;
  deletedAt?: string | null;
}

export interface ConversationCbx {
  canal: string;
  messages: MessageCbx[];
}

export interface StatsCanal {
  conversations: number;
  entrants: number;
  sortants: number;
  sortants_bot: number;
  sortants_humain: number;
  /** Délai médian (minutes) entre un message client « en attente » et la première réponse (bot ou humain). */
  premiere_reponse_mediane_min: number | null;
  /** Même chose mais en ne comptant que les réponses humaines (L'admin / équipe, ou via l'API). */
  premiere_reponse_humaine_mediane_min: number | null;
  /** Messages clients restés sans aucune réponse à ce jour. */
  sans_reponse: number;
}

export function mediane(valeurs: number[]): number | null {
  if (!valeurs.length) return null;
  const v = [...valeurs].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

const HUMAIN = new Set(["user", "api"]);
const arrondi = (x: number | null) => (x === null ? null : Math.round(x * 10) / 10);

/**
 * Délais de première réponse d'une conversation : pour chaque « tour » du client
 * (premier message entrant après une réponse sortante, ou le tout premier), délai
 * jusqu'au premier message sortant suivant. Seuls les tours commencés à partir de `depuis` comptent.
 */
export function delaisPremiereReponse(
  messages: MessageCbx[],
  depuis: number,
): { tous: number[]; humains: number[]; sansReponse: number } {
  const tri = messages
    .filter((m) => !m.deletedAt && (m.messageType === "incoming" || m.messageType === "outgoing"))
    .map((m) => ({ ...m, t: Date.parse(m.createdAt) }))
    .filter((m) => Number.isFinite(m.t))
    .sort((a, b) => a.t - b.t);
  const tous: number[] = [];
  const humains: number[] = [];
  let sansReponse = 0;
  let debutTour: number | null = null;
  let attenteHumaine: number | null = null;
  for (const m of tri) {
    if (m.messageType === "incoming") {
      if (debutTour === null) debutTour = m.t;
      if (attenteHumaine === null) attenteHumaine = m.t;
      continue;
    }
    if (debutTour !== null) {
      if (debutTour >= depuis) tous.push((m.t - debutTour) / 60_000);
      debutTour = null;
    }
    if (attenteHumaine !== null && HUMAIN.has(m.senderType)) {
      if (attenteHumaine >= depuis) humains.push((m.t - attenteHumaine) / 60_000);
      attenteHumaine = null;
    }
  }
  if (debutTour !== null && debutTour >= depuis) sansReponse++;
  return { tous, humains, sansReponse };
}

/** Agrège par canal (+ « total ») les messages créés à partir de `depuis` (ms epoch). */
export function statsParCanal(conversations: ConversationCbx[], depuis: number): Record<string, StatsCanal> {
  const acc = new Map<string, { s: StatsCanal; tous: number[]; humains: number[] }>();
  const bloc = (canal: string) => {
    let b = acc.get(canal);
    if (!b) {
      b = {
        s: { conversations: 0, entrants: 0, sortants: 0, sortants_bot: 0, sortants_humain: 0, premiere_reponse_mediane_min: null, premiere_reponse_humaine_mediane_min: null, sans_reponse: 0 },
        tous: [],
        humains: [],
      };
      acc.set(canal, b);
    }
    return b;
  };
  for (const c of conversations) {
    const recents = c.messages.filter((m) => !m.deletedAt && Date.parse(m.createdAt) >= depuis);
    if (!recents.length) continue;
    const d = delaisPremiereReponse(c.messages, depuis);
    for (const b of [bloc(c.canal || "inconnu"), bloc("total")]) {
      b.s.conversations++;
      for (const m of recents) {
        if (m.messageType === "incoming") b.s.entrants++;
        else if (m.messageType === "outgoing") {
          b.s.sortants++;
          if (HUMAIN.has(m.senderType)) b.s.sortants_humain++;
          else b.s.sortants_bot++;
        }
      }
      b.tous.push(...d.tous);
      b.humains.push(...d.humains);
      b.s.sans_reponse += d.sansReponse;
    }
  }
  const out: Record<string, StatsCanal> = {};
  for (const [canal, b] of acc) {
    out[canal] = { ...b.s, premiere_reponse_mediane_min: arrondi(mediane(b.tous)), premiere_reponse_humaine_mediane_min: arrondi(mediane(b.humains)) };
  }
  return out;
}

/** Ajoute la signature « Exemple » (ligne à part) si le texte n'est pas déjà signé (convention Exemple : toujours signer « Exemple »). */
export function signerOperatrice(texte: string): string {
  return signerAvec(texte, "Exemple");
}

/** Ajoute `signature` (ligne à part) si le texte ne se termine pas déjà par elle (nom de l'entreprise de l'expéditeur). */
export function signerAvec(texte: string, signature: string): string {
  const t = texte.trim();
  const sig = signature.trim();
  if (!sig) return t;
  const motif = sig.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[\\s,.!—–-])${motif}[\\s.!]*$`).test(t) ? t : `${t}\n\n${sig}`;
}
