/**
 * Approbations IA en clair (L'admin, 2026-12-10 : « j'ai de la misère à voir exactement ce que chaque demande fait »).
 *
 * Traduit une ActionEnAttente (outil + arguments JSON) en :
 *  - un TITRE en français (« Envoyer la soumission au client ») ;
 *  - un GENRE (envoi à l'extérieur, argent, suppression) ;
 *  - la CIBLE avec de vrais noms (« SOU-2026-0122 · Sous-sol Beauport — Amélie Essai ») au lieu des identifiants ;
 *  - les DÉTAILS lisibles (texte du courriel / texto, montants, lignes) ; le JSON brut reste disponible à part.
 *
 * Lecture seulement. Les fonctions pures (titre, genre, libellés, valeurs) sont testées dans description-demande.test.ts.
 */
import { formatCAD } from "@/lib/utils";

export type GenreDemande = "envoi" | "argent" | "suppression" | "autre";

export interface CibleDemande {
  /** « Soumission », « Client »… */
  quoi: string;
  texte: string;
  lien?: string;
}

export interface DetailDemande {
  libelle: string;
  valeur: string;
  /** Texte long (courriel, texto) : affiché en bloc. */
  long?: boolean;
}

export interface DescriptionDemande {
  titre: string;
  genre: GenreDemande;
  /** Personne concernée (client ou lead), si on la trouve. */
  personne?: string;
  cibles: CibleDemande[];
  details: DetailDemande[];
  /** Première phrase de la description de l'outil (ce qu'il fait, en général). */
  explication?: string;
}

/** Titres écrits à la main pour les demandes courantes (nom de l'action du pont, sans « action: »). */
const TITRES: Record<string, string> = {
  send_quote: "Envoyer la soumission au client (courriel + texto avec le lien de signature)",
  "contrat.valider": "Valider le contrat de la soumission (ensuite elle peut être envoyée)",
  create_client_invoice: "Créer une facture client",
  void_invoice: "Annuler une facture",
  record_invoice_payment: "Enregistrer un paiement reçu",
  reverse_journal_entry: "Contrepasser une écriture comptable",
  "comptabilite.postInvoice": "Comptabiliser la facture (écriture au grand livre)",
  "comptabilite.sendInvoiceToClient": "Envoyer la facture au client",
  "comptabilite.sendAndPostInvoice": "Comptabiliser et envoyer la facture au client",
  "comptabilite.executerOperationBancaire": "Faire un paiement / virement à partir du compte de banque",
  "versements.preparerFacture": "Préparer la facture d'un versement du projet",
  "clients.deleteClient": "Supprimer DÉFINITIVEMENT le client",
  "estimations.supprimer": "Supprimer DÉFINITIVEMENT l'estimation",
  "rendus.retirer": "Supprimer DÉFINITIVEMENT le rendu IA",
  "configurateur.envoyer": "Envoyer au client le lien de son configurateur 3D",
  "conversations.sendLeadEmail": "Envoyer un courriel au lead",
  "conversations.sendLeadMessage": "Envoyer un texto au lead",
  "entreprise.enregistrer": "Modifier les informations de l'entreprise",
};

const NOMS_GENRE: Record<GenreDemande, string> = {
  envoi: "Envoi à l'extérieur",
  argent: "Argent",
  suppression: "Suppression définitive",
  autre: "Action sensible",
};
export const libelleGenre = (g: GenreDemande): string => NOMS_GENRE[g];

export const nomAction = (outil: string): string => (outil.startsWith("action:") ? outil.slice("action:".length) : outil);

export function genreDe(categorie: string | undefined, outil: string): GenreDemande {
  if (categorie === "sortant") return "envoi";
  if (categorie === "argent") return "argent";
  if (categorie === "suppression") return "suppression";
  const n = nomAction(outil);
  if (/supprim|delete|retirer|void|annul/i.test(n)) return "suppression";
  if (/invoice|factur|paiement|payment|journal|bancaire|versement/i.test(n)) return "argent";
  if (/send|envoy|courriel|texto|publi/i.test(n)) return "envoi";
  return "autre";
}

/** Première phrase d'une description d'outil, coupée proprement. */
export function premierePhrase(description: string | undefined, max = 180): string | undefined {
  if (!description) return undefined;
  const p = description.replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s/)[0] ?? "";
  if (!p) return undefined;
  return p.length > max ? `${p.slice(0, max - 1).trimEnd()}…` : p;
}

export function titreDe(outil: string, description?: string): string {
  const n = nomAction(outil);
  if (TITRES[n]) return TITRES[n];
  const p = premierePhrase(description, 110);
  if (p) return p.replace(/[.]$/, "");
  return n;
}

// ── Identifiants → vraies fiches ──────────────────────────────────────────────

export type Entite = "devis" | "client" | "lead" | "projet" | "estimation" | "facture" | "document" | "configurateur";

const PAR_CLE: Record<string, Entite> = {
  quoteId: "devis",
  devisId: "devis",
  soumissionId: "devis",
  clientId: "client",
  leadId: "lead",
  projectId: "projet",
  projetId: "projet",
  estimationId: "estimation",
  estimateId: "estimation",
  invoiceId: "facture",
  factureId: "facture",
  documentId: "document",
  configurateurId: "configurateur",
};

/** Quelle fiche désigne cet argument (nom de la clé, sinon description du schéma, sinon module de l'action pour « id »). */
export function entiteDe(cle: string, descriptionSchema: string | undefined, nomDAction: string): Entite | null {
  if (PAR_CLE[cle]) return PAR_CLE[cle];
  const d = (descriptionSchema ?? "").toLowerCase();
  if (cle === "id" || cle.endsWith("Id")) {
    if (/^(devis|soumission)/.test(d)) return "devis";
    if (/^client/.test(d)) return "client";
    if (/^lead/.test(d)) return "lead";
    if (/^projet/.test(d)) return "projet";
    if (/^estimation/.test(d)) return "estimation";
    if (/^facture(?! fournisseur)/.test(d)) return "facture";
    if (/^(rendu|document|fichier)/.test(d)) return "document";
    if (/^configurateur/.test(d)) return "configurateur";
  }
  if (cle !== "id") return null;
  const mod = nomDAction.split(".")[0];
  const parModule: Record<string, Entite> = {
    clients: "client",
    leads: "lead",
    projets: "projet",
    estimations: "estimation",
    devis: "devis",
    configurateur: "configurateur",
    rendus: "document",
  };
  if (parModule[mod]) return parModule[mod];
  if (/invoice|facture/i.test(nomDAction)) return "facture";
  return null;
}

const QUOI: Record<Entite, string> = {
  devis: "Soumission",
  client: "Client",
  lead: "Lead",
  projet: "Projet",
  estimation: "Estimation",
  facture: "Facture",
  document: "Fichier",
  configurateur: "Configurateur 3D",
};

// ── Valeurs lisibles ───────────────────────────────────────────────────────────

const CLES_TEXTE_LONG = new Set(["texto", "message", "body", "corps", "courriel", "texte", "text", "contenu", "note", "notes", "html"]);
const CLES_MONTANT = /^(montant|amount|total|prix|sousTotal|tps|tvq)$/i;

const LIBELLES: Record<string, string> = {
  objet: "Objet",
  subject: "Objet",
  texto: "Texto",
  message: "Message",
  texte: "Texte",
  courriel: "Courriel",
  canal: "Envoyé par",
  montant: "Montant",
  date: "Date",
  lignes: "Lignes",
  envoyer: "Envoyer au client",
  clientNom: "Client",
  fournisseur: "Fournisseur",
  reference: "Référence",
  note: "Note",
  type: "Type",
  rang: "Versement no",
  relance: "Relance",
  email: "Courriel",
  to: "Destinataire",
  telephone: "Téléphone",
  phone: "Téléphone",
};

const CANAUX: Record<string, string> = { les_deux: "courriel + texto", courriel: "courriel", texto: "texto", email: "courriel", sms: "texto" };

/** Libellé d'un argument : table, sinon description du schéma (avant la parenthèse), sinon la clé en mots. */
export function libelleArgument(cle: string, descriptionSchema?: string): string {
  if (LIBELLES[cle]) return LIBELLES[cle];
  const d = descriptionSchema?.split(/[(:.;]/)[0]?.trim();
  if (d && d.length <= 50) return d;
  return cle.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

/** Valeur lisible (null = ne rien montrer). */
export function valeurLisible(cle: string, v: unknown): { valeur: string; long: boolean } | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "boolean") return { valeur: v ? "Oui" : "Non", long: false };
  if (typeof v === "number") return { valeur: CLES_MONTANT.test(cle) ? formatCAD(v) : String(v), long: false };
  if (typeof v === "string") {
    if (cle === "canal" && CANAUX[v]) return { valeur: CANAUX[v], long: false };
    if (CLES_MONTANT.test(cle) && Number.isFinite(Number(v))) return { valeur: formatCAD(Number(v)), long: false };
    return { valeur: v, long: CLES_TEXTE_LONG.has(cle) || v.length > 90 || v.includes("\n") };
  }
  if (Array.isArray(v)) {
    if (!v.length) return null;
    const lignes = v.map((x) => {
      if (x && typeof x === "object") {
        const o = x as Record<string, unknown>;
        const desc = o.description ?? o.libelle ?? o.nom ?? o.titre ?? o.name;
        const m = o.montant ?? o.amount ?? o.total ?? o.prix;
        const qte = o.quantite ?? o.qty;
        const partie = [desc ? String(desc) : null, qte !== undefined ? `× ${qte}` : null, m !== undefined && Number.isFinite(Number(m)) ? formatCAD(Number(m)) : null].filter(Boolean);
        return partie.length ? `• ${partie.join(" — ")}` : `• ${JSON.stringify(x)}`;
      }
      return `• ${String(x)}`;
    });
    return { valeur: lignes.join("\n"), long: true };
  }
  return { valeur: JSON.stringify(v, null, 2), long: true };
}

/** Ce qui partira vraiment (aperçu calculé à la demande : configurateur, vidéo…). */
export function detailsApercu(apercu: unknown): DetailDemande[] {
  if (!apercu || typeof apercu !== "object") return [];
  const a = apercu as Record<string, unknown>;
  const out: DetailDemande[] = [];
  const dest = a.destinataire as Record<string, unknown> | undefined;
  if (dest && typeof dest === "object") {
    const d = [dest.nom, dest.courriel, dest.telephone].filter((x) => typeof x === "string" && x).join(" · ");
    if (d) out.push({ libelle: "Destinataire", valeur: d });
  }
  const c = a.courriel as Record<string, unknown> | undefined;
  if (c && typeof c === "object") {
    if (typeof c.objet === "string") out.push({ libelle: "Objet du courriel", valeur: c.objet });
    if (typeof c.texte === "string") out.push({ libelle: "Courriel qui partira", valeur: c.texte, long: true });
  }
  if (typeof a.texto === "string") out.push({ libelle: "Texto qui partira", valeur: a.texto, long: true });
  if (typeof a.lien === "string") out.push({ libelle: "Lien", valeur: a.lien });
  return out;
}

// ── Assemblage (avec la base) ──────────────────────────────────────────────────

interface ActionCatalogue {
  description?: string;
  categorie?: string;
  proprietes?: Record<string, { description?: string }>;
}

async function catalogueDe(outil: string): Promise<ActionCatalogue> {
  try {
    if (outil.startsWith("action:")) {
      const { CATALOGUE_PAR_NOM } = await import("@/lib/mcp/pont/catalogue");
      const a = CATALOGUE_PAR_NOM.get(nomAction(outil));
      if (!a) return {};
      return { description: a.description, categorie: a.categorie, proprietes: a.schema.properties as ActionCatalogue["proprietes"] };
    }
    const { MCP_TOOLS_BY_NAME } = await import("@/lib/mcp/tools");
    const t = MCP_TOOLS_BY_NAME.get(outil);
    if (!t) return {};
    return { description: t.description, proprietes: (t.inputSchema as { properties?: ActionCatalogue["proprietes"] }).properties };
  } catch {
    return {};
  }
}

type Db = Awaited<ReturnType<typeof import("@/lib/organisation/db").prismaOrg>>["db"];

interface Resolu {
  texte: string;
  lien?: string;
  personne?: string;
}

const joindre = (...p: (string | null | undefined | false)[]) => p.filter(Boolean).join(" · ");

async function resoudre(db: Db, e: Entite, id: string): Promise<Resolu | null> {
  switch (e) {
    case "devis": {
      const q = await db.quote.findUnique({ where: { id }, select: { numero: true, titre: true, total: true, status: true, client: { select: { name: true } }, lead: { select: { title: true } } } });
      if (!q) return null;
      return { texte: joindre(q.numero, q.titre, formatCAD(Number(q.total))), lien: `/devis/${id}`, personne: q.client?.name ?? q.lead?.title };
    }
    case "client": {
      const c = await db.client.findUnique({ where: { id }, select: { name: true } });
      return c ? { texte: c.name, lien: `/clients/${id}`, personne: c.name } : null;
    }
    case "lead": {
      const l = await db.lead.findUnique({ where: { id }, select: { title: true, client: { select: { name: true } } } });
      return l ? { texte: l.title, lien: `/leads/${id}`, personne: l.client?.name ?? l.title } : null;
    }
    case "projet": {
      const p = await db.project.findUnique({ where: { id }, select: { numero: true, name: true, client: { select: { name: true } } } });
      return p ? { texte: joindre(p.numero, p.name), lien: `/projets/${id}`, personne: p.client?.name } : null;
    }
    case "estimation": {
      const x = await db.estimate.findUnique({ where: { id }, select: { titre: true, version: true, clientId: true, leadId: true } });
      if (!x) return null;
      const personne = x.clientId
        ? (await db.client.findUnique({ where: { id: x.clientId }, select: { name: true } }))?.name
        : x.leadId
          ? (await db.lead.findUnique({ where: { id: x.leadId }, select: { title: true } }))?.title
          : undefined;
      return { texte: joindre(x.titre, `version ${x.version}`), lien: `/estimations/${id}`, personne };
    }
    case "facture": {
      const f = await db.invoice.findUnique({ where: { id }, select: { numero: true, total: true, statut: true, client: { select: { name: true } } } });
      return f ? { texte: joindre(f.numero, formatCAD(Number(f.total)), f.statut.toLowerCase()), lien: `/comptabilite/factures/${id}`, personne: f.client.name } : null;
    }
    case "document": {
      const d = await db.document.findUnique({ where: { id }, select: { nom: true, client: { select: { name: true } } } });
      return d ? { texte: d.nom, personne: d.client?.name } : null;
    }
    case "configurateur": {
      const c = await db.configurateur.findUnique({ where: { id }, select: { titre: true, client: { select: { name: true } }, lead: { select: { title: true } } } });
      return c ? { texte: c.titre, lien: `/configurateurs/${id}`, personne: c.client?.name ?? c.lead?.title } : null;
    }
  }
}

const CLES_CACHEES = new Set(["confirme", "apercu"]);

/** Décrit une demande en clair. Ne lance jamais d'erreur : au pire, titre = nom de l'outil et détails bruts. */
export async function decrireDemande(db: Db, outil: string, args: unknown): Promise<DescriptionDemande> {
  const cat = await catalogueDe(outil);
  const n = nomAction(outil);
  const a = args && typeof args === "object" && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
  const cibles: CibleDemande[] = [];
  const details: DetailDemande[] = [];
  let personne: string | undefined;

  for (const [cle, v] of Object.entries(a)) {
    if (CLES_CACHEES.has(cle)) continue;
    const descSchema = cat.proprietes?.[cle]?.description;
    const ent = typeof v === "string" && v ? entiteDe(cle, descSchema, n) : null;
    if (ent) {
      const r = await resoudre(db, ent, v as string).catch(() => null);
      cibles.push({ quoi: QUOI[ent], texte: r?.texte ?? `introuvable (${String(v).slice(0, 12)}…)`, lien: r?.lien });
      personne ??= r?.personne ?? undefined;
      continue;
    }
    if (cle === "clientNom" && typeof v === "string") personne ??= v;
    const val = valeurLisible(cle, v);
    if (val) details.push({ libelle: libelleArgument(cle, descSchema), valeur: val.valeur, long: val.long });
  }
  details.push(...detailsApercu(a.apercu));

  return {
    titre: titreDe(outil, cat.description),
    genre: genreDe(cat.categorie, outil),
    personne,
    cibles,
    // Textes courts d'abord, puis les blocs (courriel, texto, lignes).
    details: [...details.filter((d) => !d.long), ...details.filter((d) => d.long)],
    explication: TITRES[n] ? premierePhrase(cat.description) : undefined,
  };
}

/** Une ligne pour le texto d'avis à l'admin : « Envoyer la soumission au client — Amélie Essai ». */
export function resumeCourt(d: DescriptionDemande): string {
  const titre = d.titre.replace(/\s*\(.*\)$/, "");
  return d.personne ? `${titre} — ${d.personne}` : titre;
}
