/**
 * Module 16 (R7, R8) — gabarits des tâches administratives de démarrage. Contenu de départ créé à la première
 * lecture si l'entreprise n'en a aucun (modifiable ensuite : Réglages / outil MCP gabarits_demarrage).
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import type { ItemGabarit } from "./plan";

type Db = PrismaClient | Prisma.TransactionClient;

export const GABARITS_DEPART: { nom: string; typeSoumission: string; items: ItemGabarit[] }[] = [
  {
    nom: "Rénovation intérieure",
    typeSoumission: "RENOVATION_INTERIEURE",
    items: [
      { titre: "Vérifier si un permis municipal est requis", type: "TODO", ancrage: "SIGNATURE", decalageJoursOuvrables: 2 },
      { titre: "Protection des lieux et plan de circulation", description: "Planchers, escaliers, meubles restants ; trajet de l'équipe et des matériaux.", type: "TODO", ancrage: "DEBUT", decalageJoursOuvrables: -2 },
      { titre: "Coupure d'eau / d'électricité à planifier", type: "TODO", ancrage: "DEBUT", decalageJoursOuvrables: -3 },
      { titre: "Conteneur ou disposition des débris", type: "TODO", ancrage: "DEBUT", decalageJoursOuvrables: -3 },
      { titre: "Rappel au client la veille du début", type: "TODO", ancrage: "DEBUT", decalageJoursOuvrables: -1 },
      { titre: "Photos avant travaux", type: "TODO", ancrage: "DEBUT", decalageJoursOuvrables: 0 },
      { titre: "Inspection finale avec le client", type: "TODO", ancrage: "FIN", decalageJoursOuvrables: 0 },
      { titre: "Photos après travaux", type: "TODO", ancrage: "FIN", decalageJoursOuvrables: 0 },
      { titre: "Demande d'avis au client", type: "TODO", ancrage: "FIN", decalageJoursOuvrables: 2 },
    ],
  },
  {
    nom: "Extérieur / terrassement",
    typeSoumission: "EXTERIEUR",
    items: [
      { titre: "Demande Info-Excavation", description: "info-ex.com — au moins 4 jours ouvrables avant de creuser ; noter le n° de demande et la validité dans « Avant de commencer » (fiche du projet).", type: "TODO", ancrage: "DEBUT", decalageJoursOuvrables: -5, condition: "typeSoumission == 'EXTERIEUR'" },
      { titre: "Vérifier si un permis municipal est requis", type: "TODO", ancrage: "SIGNATURE", decalageJoursOuvrables: 2 },
      { titre: "Localisation des services (eau, égout, électricité, gaz)", type: "TODO", ancrage: "DEBUT", decalageJoursOuvrables: -3 },
      { titre: "Accès de la machinerie à valider", type: "TODO", ancrage: "DEBUT", decalageJoursOuvrables: -3 },
      { titre: "Disposition des déblais à prévoir", type: "TODO", ancrage: "DEBUT", decalageJoursOuvrables: -2 },
      { titre: "Rappel au client la veille du début", type: "TODO", ancrage: "DEBUT", decalageJoursOuvrables: -1 },
      { titre: "Photos avant travaux", type: "TODO", ancrage: "DEBUT", decalageJoursOuvrables: 0 },
      { titre: "Photos après travaux", type: "TODO", ancrage: "FIN", decalageJoursOuvrables: 0 },
      { titre: "Demande d'avis au client", type: "TODO", ancrage: "FIN", decalageJoursOuvrables: 2 },
    ],
  },
];

/** Nettoie les items d'un gabarit (saisie libre : interface, MCP). Lève une erreur lisible si rien de valide. */
export function itemsValides(v: unknown): ItemGabarit[] {
  if (!Array.isArray(v)) throw new Error("items : une liste est attendue.");
  const out: ItemGabarit[] = [];
  for (const x of v) {
    if (!x || typeof x !== "object") continue;
    const o = x as Record<string, unknown>;
    const titre = typeof o.titre === "string" ? o.titre.trim().slice(0, 200) : "";
    if (!titre) continue;
    const ancrage = o.ancrage === "SIGNATURE" || o.ancrage === "FIN" ? o.ancrage : "DEBUT";
    const d = Math.trunc(Number(o.decalageJoursOuvrables) || 0);
    out.push({
      titre,
      type: o.type === "JALON" ? "JALON" : "TODO",
      ancrage,
      decalageJoursOuvrables: Math.max(-60, Math.min(60, d)),
      ...(typeof o.description === "string" && o.description.trim() ? { description: o.description.trim().slice(0, 1000) } : {}),
      ...(typeof o.assigneRole === "string" && o.assigneRole.trim() ? { assigneRole: o.assigneRole.trim().slice(0, 40) } : {}),
      ...(typeof o.condition === "string" && o.condition.trim() ? { condition: o.condition.trim().slice(0, 200) } : {}),
    });
  }
  if (!out.length) throw new Error("Aucun item valide (chaque item a au moins un titre).");
  return out.slice(0, 60);
}

/** Crée les gabarits de départ si l'entreprise n'en a aucun. */
export async function assurerGabarits(db: Db, organizationId: string): Promise<void> {
  if (await db.projectStartTemplate.count()) return;
  for (const g of GABARITS_DEPART) {
    await db.projectStartTemplate.create({ data: { organizationId, nom: g.nom, typeSoumission: g.typeSoumission, items: g.items as unknown as Prisma.InputJsonValue } });
  }
}

/** Gabarit actif qui correspond : type de soumission d'abord, puis catégorie de travaux, puis « tous ». */
export async function gabaritPour(db: Db, organizationId: string, typeSoumission: string | null, categorieTravauxId: string | null, lecture = false): Promise<{ nom: string; items: ItemGabarit[] } | null> {
  if (!lecture) await assurerGabarits(db, organizationId);
  let tous = await db.projectStartTemplate.findMany({ where: { actif: true }, orderBy: { createdAt: "asc" } });
  // Aperçu (dryRun) avant toute génération : rien n'est écrit, on montre les gabarits de départ.
  if (!tous.length && lecture && !(await db.projectStartTemplate.count())) {
    tous = GABARITS_DEPART.map((g, i) => ({ id: `depart-${i}`, organizationId, nom: g.nom, typeSoumission: g.typeSoumission, categorieTravauxId: null, actif: true, items: g.items as unknown as Prisma.JsonValue, createdAt: new Date(), updatedAt: new Date() }));
  }
  const type = typeSoumission ?? "EXTERIEUR";
  const g =
    tous.find((t) => t.typeSoumission === type && (!t.categorieTravauxId || t.categorieTravauxId === categorieTravauxId)) ??
    tous.find((t) => !t.typeSoumission && t.categorieTravauxId && t.categorieTravauxId === categorieTravauxId) ??
    tous.find((t) => !t.typeSoumission && !t.categorieTravauxId);
  if (!g) return null;
  try { return { nom: g.nom, items: itemsValides(g.items) }; } catch { return { nom: g.nom, items: [] }; }
}
