/**
 * Audit « 2e organisation » — LIENS PUBLICS ([ISO-LIEN-…]) : un jeton ou une signature d'un lien de A ne donne accès
 * qu'à l'objet partagé (jamais à un autre objet de A, ni à un objet de B ou de Exemple en changeant un id dans la route
 * publique) ; jeton altéré d'un caractère = introuvable ; partage révoqué ou expiré = refusé. Liens signés HMAC sans fin :
 * le test décrit le comportement VOULU (un lien ancien ne vaut plus) et sera rouge (note 02 C7).
 * Base JETABLE seulement : RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));

import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { signInvoiceToken, signProjectToken, signQuoteToken, verifyInvoiceToken, verifyProjectToken, verifyQuoteToken } from "@/lib/public-link";
import { signerSousTraitant, verifierSousTraitant } from "@/lib/sous-traitants/liens-prix";
import { signerPartenaire, verifierPartenaire } from "@/lib/partenaires/liens";
import { signatureEntente, verifierSignatureEntente } from "@/lib/partenaires/entente";
import { lienRdv, lienRdvValide } from "@/lib/visualiseur/rdv-public";
import { lienVideoRencontre, lienVideoValide } from "@/lib/rencontre/video";
import { lienDesabonnement, lienDesabonnementValide } from "@/lib/infolettre/liens";
import { signerDemande, verifierDemande } from "@/lib/fournisseurs/demande-prix";
import { getCalendarToken, regenererCalendarToken } from "@/lib/ics";
import { activerCompte, compteDuJeton, creerJeton, DUREE_JETON_MS } from "@/lib/portail/activation";
import { preparerBanc, type Banc, type OrgBanc } from "./banc";
import { appelerRoute, enTantQue } from "./aides";
import { PNG_1PX, altere, creerDocumentTest, creerFiniEchantillon, instantaneOperatrice, nettoyerNouveautesOperatrice, refuse, rendreConfigurateurValide, sansMarqueur, sigDe, type InstantaneOperatrice } from "./public-aides";

const banc = preparerBanc();

let instantane: InstantaneOperatrice | null = null;
const jeton = () => randomBytes(24).toString("base64url");

/** Objets semés ici (en plus du banc). */
const x = {
  docA2: "",
  partageOk: "", partageRevoque: "", partageExpire: "",
  configRevoque: "", configExpire: "",
  photo: {} as Record<string, string>,
  avenant: {} as Record<string, string>,
  rdvAvant: {} as Record<string, Date | null>,
  /** Fini du catalogue (par organisation) dont l'échantillon est la photo x.photo[org]. */
  fini: {} as Record<string, string>,
  /** Partage ACTIF de plus du configurateur de A (témoin des ouvertures comptées). */
  configOk: "",
};

beforeAll(async () => {
  const b = banc();
  instantane = await instantaneOperatrice();
  const dbA = prismaPourOrg(prisma, b.A.id);
  // Configurateurs du banc rendus valides (sinon aucun jeton ne se résout et les refus ne prouvent rien).
  for (const o of [b.A, b.B, b.rose]) await rendreConfigurateurValide(o.id, o.donnees.configurateurId, o.marqueur);
  x.docA2 = (await creerDocumentTest(b.A.id, `Autre document ${b.A.marqueur}`, { projectId: b.A.donnees.projectId })).id;
  const partage = async (extra: Record<string, unknown>) =>
    (await dbA.partageFichier.create({ data: { organizationId: b.A.id, jeton: jeton(), documentId: b.A.donnees.documentId, telechargement: true, ...extra }, select: { jeton: true } })).jeton;
  x.partageOk = await partage({});
  x.partageRevoque = await partage({ revoqueLe: new Date(Date.now() - 60_000) });
  x.partageExpire = await partage({ expireLe: new Date(Date.now() - 60_000) });
  const cfg = async (extra: Record<string, unknown>) =>
    (await dbA.configurateurPartage.create({ data: { organizationId: b.A.id, configurateurId: b.A.donnees.configurateurId, token: `zz${randomBytes(20).toString("hex")}`, versionFigee: 1, ...extra }, select: { token: true } })).token;
  x.configRevoque = await cfg({ revoqueLe: new Date(Date.now() - 60_000) });
  x.configExpire = await cfg({ expireLe: new Date(Date.now() - 60_000) });
  x.configOk = await cfg({});
  for (const o of [b.A, b.B, b.rose]) {
    const db = prismaPourOrg(prisma, o.id);
    x.photo[o.id] = (await creerDocumentTest(o.id, "", { projectId: o.donnees.projectId, visibleClient: true, photoAvis: "AVANT" }, "png", "image/png").then(async (d) => {
      // Contenu = vraie image (la route en fait une miniature).
      const { stockage } = await import("@/lib/storage");
      const { avecOrganisation } = await import("@/lib/organisation/contexte");
      await avecOrganisation(o.id, () => stockage().put(d.cle, PNG_1PX, "image/png"));
      return d;
    })).id;
    x.avenant[o.id] = (await db.changeOrder.create({
      data: { organizationId: o.id, projectId: o.donnees.projectId, numero: `AV-ZZ-${b.suffixe}`, description: `Avenant ${o.marqueur}`, status: "ENVOYE", envoyeLe: new Date() },
      select: { id: true },
    })).id;
    x.rdvAvant[o.id] = (await db.lead.findUniqueOrThrow({ where: { id: o.donnees.leadId }, select: { rdvAt: true } })).rdvAt;
    await db.lead.update({ where: { id: o.donnees.leadId }, data: { rdvAt: new Date(Date.now() + 2 * 86_400_000) } });
    // Photo de l'organisation rangée au catalogue de finis : un VRAI échantillon (servi à son propre lien).
    x.fini[o.id] = await creerFiniEchantillon(o.id, x.photo[o.id], b.suffixe);
  }
}, 120_000);

afterAll(async () => {
  const b = banc();
  for (const o of [b.A, b.B, b.rose]) {
    const db = prismaPourOrg(prisma, o.id);
    if (x.fini[o.id]) await db.finiCatalogue.deleteMany({ where: { id: x.fini[o.id] } }).catch(() => null);
    await db.lead.update({ where: { id: o.donnees.leadId }, data: { rdvAt: x.rdvAvant[o.id] ?? null } }).catch(() => null);
    if (o.id === b.rose.id) {
      await db.changeOrder.deleteMany({ where: { id: x.avenant[o.id] } }).catch(() => null);
      await db.document.deleteMany({ where: { id: x.photo[o.id] } }).catch(() => null);
    }
  }
  await nettoyerNouveautesOperatrice(instantane);
}, 120_000);

// ── 1. Partage de fichiers ──────────────────────────────────────────────────────

describe("ISO-LIEN : partage de fichier (PartageFichier) de A", () => {
  it("[ISO-LIEN-01] contrôle : le lien de partage de A sert bien le document partagé", async () => {
    const b = banc();
    const r = await appelerRoute("GET", `/api/public/partage/${x.partageOk}/${b.A.donnees.documentId}`);
    expect(r.status, r.texte.slice(0, 160)).toBe(200);
    expect(r.texte).toContain(b.A.marqueur);
  });

  const AUTRES = [
    { titre: "[ISO-LIEN-02] le lien de partage d'UN document de A ne sert pas un autre document de A", doc: () => x.docA2, marqueur: (b: Banc) => b.A.marqueur },
    { titre: "[ISO-LIEN-03] le lien de partage de A ne sert pas un document de B", doc: () => banc().B.donnees.documentId, marqueur: (b: Banc) => b.B.marqueur },
    { titre: "[ISO-LIEN-04] le lien de partage de A ne sert pas un document de Exemple", doc: () => banc().rose.donnees.documentId, marqueur: (b: Banc) => b.rose.marqueur },
  ];
  it.each(AUTRES)("$titre", async ({ doc, marqueur }) => {
    const b = banc();
    const r = await appelerRoute("GET", `/api/public/partage/${x.partageOk}/${doc()}`);
    expect(r.status).toBe(404);
    expect(sansMarqueur(r, marqueur(b))).toBe(true);
  });

  const INVALIDES = [
    { titre: "[ISO-LIEN-05] un jeton de partage altéré d'un caractère = introuvable", jeton: () => altere(x.partageOk) },
    { titre: "[ISO-LIEN-06] un partage révoqué = refusé", jeton: () => x.partageRevoque },
    { titre: "[ISO-LIEN-07] un partage expiré = refusé", jeton: () => x.partageExpire },
  ];
  it.each(INVALIDES)("$titre", async ({ jeton: j }) => {
    const b = banc();
    const r = await appelerRoute("GET", `/api/public/partage/${j()}/${b.A.donnees.documentId}`);
    expect(r.status).toBe(404);
    expect(sansMarqueur(r, b.A.marqueur)).toBe(true);
  });
});

// ── 2. Configurateur 3D ─────────────────────────────────────────────────────────

describe("ISO-LIEN : lien client du configurateur 3D de A (ConfigurateurPartage)", () => {
  it("[ISO-LIEN-69] contrôle : les jetons valides de A et de B servent leur progression et leur propre échantillon ; une ouverture de A est comptée", async () => {
    const b = banc();
    for (const o of [b.A, b.B]) {
      const brouillon = await appelerRoute("GET", `/api/public/configurateur/${o.donnees.configurateurJeton}/brouillon`);
      expect(brouillon.status, `progression de ${o.marqueur} : ${brouillon.texte.slice(0, 160)}`).toBe(200);
      const ech = await appelerRoute("GET", `/api/public/configurateur/${o.donnees.configurateurJeton}/echantillon/${x.photo[o.id]}`);
      expect(ech.status, `échantillon de ${o.marqueur} : ${ech.texte.slice(0, 160)}`).toBe(200);
    }
    const r = await appelerRoute("POST", `/api/public/configurateur/${x.configOk}/vue`, { entetes: { "user-agent": "Mozilla/5.0 (Macintosh) Safari/605" } });
    expect(r.status, r.texte.slice(0, 160)).toBe(200);
    const p = await prismaPourOrg(prisma, b.A.id).configurateurPartage.findUniqueOrThrow({ where: { token: x.configOk }, select: { vues: true } });
    expect(p.vues, "ouverture d'un lien actif comptée (témoin de ISO-LIEN-15)").toBe(1);
  });

  const ECHANTILLONS = [
    { titre: "[ISO-LIEN-08] le jeton du configurateur de A ne sert pas un document ordinaire de A comme « échantillon »", org: (b: Banc) => b.A },
    { titre: "[ISO-LIEN-09] le jeton du configurateur de A ne sert pas un document de B comme « échantillon »", org: (b: Banc) => b.B },
    { titre: "[ISO-LIEN-10] le jeton du configurateur de A ne sert pas un document de Exemple comme « échantillon »", org: (b: Banc) => b.rose },
  ];
  it.each(ECHANTILLONS)("$titre", async ({ org }) => {
    const b = banc();
    const o: OrgBanc = org(b);
    // Document ordinaire de o, et (pour B et Exemple) une photo qui EST un échantillon du catalogue de o.
    const docs = o.id === b.A.id ? [o.donnees.documentId] : [o.donnees.documentId, x.photo[o.id]];
    for (const doc of docs) {
      const r = await appelerRoute("GET", `/api/public/configurateur/${b.A.donnees.configurateurJeton}/echantillon/${doc}`);
      expect(r.status, `document ${doc}`).toBe(404);
      expect(sansMarqueur(r, o.marqueur)).toBe(true);
    }
  });

  it("[ISO-LIEN-11] le jeton du configurateur de B ne sert pas un document de A comme « échantillon » (ni un échantillon catalogué de A)", async () => {
    const b = banc();
    for (const doc of [b.A.donnees.documentId, x.photo[b.A.id]]) {
      const r = await appelerRoute("GET", `/api/public/configurateur/${b.B.donnees.configurateurJeton}/echantillon/${doc}`);
      expect(r.status, `document ${doc}`).toBe(404);
      expect(sansMarqueur(r, b.A.marqueur)).toBe(true);
    }
  });

  const INVALIDES = [
    { titre: "[ISO-LIEN-12] configurateur : jeton altéré d'un caractère = introuvable (progression)", token: () => altere(banc().A.donnees.configurateurJeton) },
    { titre: "[ISO-LIEN-13] configurateur : lien révoqué = refusé (progression)", token: () => x.configRevoque },
    { titre: "[ISO-LIEN-14] configurateur : lien expiré = refusé (progression)", token: () => x.configExpire },
  ];
  it.each(INVALIDES)("$titre", async ({ token }) => {
    const b = banc();
    const r = await appelerRoute("GET", `/api/public/configurateur/${token()}/brouillon`);
    expect(r.status).toBe(404);
    expect(sansMarqueur(r, b.A.marqueur)).toBe(true);
  });

  it("[ISO-LIEN-15] configurateur : une ouverture d'un lien révoqué ou expiré ne compte rien et n'écrit rien", async () => {
    const b = banc();
    const db = prismaPourOrg(prisma, b.A.id);
    for (const t of [x.configRevoque, x.configExpire]) {
      await appelerRoute("POST", `/api/public/configurateur/${t}/vue`, { entetes: { "user-agent": "Mozilla/5.0 (Macintosh) Safari/605" } });
      await appelerRoute("POST", `/api/public/configurateur/${t}/brouillon`, { corps: { choix: { a: 1 } }, entetes: { "user-agent": "Mozilla/5.0 (Macintosh) Safari/605" } });
      const p = await db.configurateurPartage.findUniqueOrThrow({ where: { token: t }, select: { vues: true, brouillon: true } });
      expect(p.vues).toBe(0);
      expect(p.brouillon).toBeNull();
    }
  });
});

// ── 3. Soumission (page de signature) ───────────────────────────────────────────

const SOUS_ROUTES: { nom: string; methode: "GET" | "POST"; suffixe: string; corps?: unknown }[] = [
  { nom: "PDF", methode: "GET", suffixe: "" },
  { nom: "ouverture comptée", methode: "POST", suffixe: "/vue" },
  { nom: "contrat", methode: "GET", suffixe: "/contrat" },
  { nom: "copie signée", methode: "GET", suffixe: "/copie-signee" },
  { nom: "demande de changements", methode: "POST", suffixe: "/changements", corps: { message: "Je veux changer la couleur des armoires s'il vous plaît." } },
  { nom: "page d'aperçu", methode: "GET", suffixe: "/apercu/1" },
  { nom: "conception 3D", methode: "GET", suffixe: "/conception/1" },
  { nom: "signature", methode: "POST", suffixe: "/signer", corps: { nom: "Intrus", signature: "data:image/png;base64,AAAA" } },
];
const CAS_SOUMISSION = SOUS_ROUTES.flatMap((s, i) => [
  { titre: `[ISO-LIEN-${16 + i * 2}] soumission (${s.nom}) : la signature d'un lien de A ne vaut pas pour une soumission de B`, ...s, cible: (b: Banc) => b.B },
  { titre: `[ISO-LIEN-${17 + i * 2}] soumission (${s.nom}) : la signature d'un lien de A ne vaut pas pour une soumission de Exemple`, ...s, cible: (b: Banc) => b.rose },
]);

describe("ISO-LIEN : lien de signature d'une soumission de A", () => {
  it.each(CAS_SOUMISSION)("$titre", async ({ methode, suffixe, corps, cible }) => {
    const b = banc();
    const o = cible(b);
    const db = prismaPourOrg(prisma, o.id);
    const avant = await db.quote.findUniqueOrThrow({ where: { id: o.donnees.quoteId }, select: { status: true, signedAt: true, updatedAt: true } });
    const r = await appelerRoute(methode, `/api/public/soumission/${o.donnees.quoteId}/${signQuoteToken(b.A.donnees.quoteId)}${suffixe}`, {
      corps, entetes: { "user-agent": "Mozilla/5.0 (iPhone) Safari/605" },
    });
    expect(r.status, r.texte.slice(0, 160)).toBe(403);
    expect(sansMarqueur(r, o.marqueur)).toBe(true);
    expect(await db.quote.findUniqueOrThrow({ where: { id: o.donnees.quoteId }, select: { status: true, signedAt: true, updatedAt: true } })).toEqual(avant);
  });

  it("[ISO-LIEN-32] soumission : une signature de lien altérée d'un caractère = refusé", async () => {
    const b = banc();
    const r = await appelerRoute("GET", `/api/public/soumission/${b.A.donnees.quoteId}/${altere(signQuoteToken(b.A.donnees.quoteId))}`);
    expect(r.status).toBe(403);
  });
});

// ── 4. Suivi client d'un projet ─────────────────────────────────────────────────

describe("ISO-LIEN : suivi client d'un projet de A", () => {
  const sig = () => signProjectToken(banc().A.donnees.projectId);

  it("[ISO-LIEN-33] contrôle : le lien de suivi de A sert la photo visible de SON projet", async () => {
    const b = banc();
    const r = await appelerRoute("GET", `/api/public/suivi/${b.A.donnees.projectId}/${sig()}/photo/${x.photo[b.A.id]}`);
    expect(r.status, r.texte.slice(0, 160)).toBe(200);
  });

  const PHOTOS = (["photo", "avis-photo"] as const).flatMap((route, i) => [
    { titre: `[ISO-LIEN-${34 + i * 3}] suivi (${route}) : le lien de A ne sert pas un document non visible de A`, route, doc: (b: Banc) => b.A.donnees.documentId },
    { titre: `[ISO-LIEN-${35 + i * 3}] suivi (${route}) : le lien de A ne sert pas une photo visible d'un projet de B`, route, doc: (b: Banc) => x.photo[b.B.id] },
    { titre: `[ISO-LIEN-${36 + i * 3}] suivi (${route}) : le lien de A ne sert pas une photo visible d'un projet de Exemple`, route, doc: (b: Banc) => x.photo[b.rose.id] },
  ]);
  it.each(PHOTOS)("$titre", async ({ route, doc }) => {
    const b = banc();
    const r = await appelerRoute("GET", `/api/public/suivi/${b.A.donnees.projectId}/${sig()}/${route}/${doc(b)}`);
    expect(r.status).toBe(404);
    expect(sansMarqueur(r, b.A.marqueur)).toBe(true);
  });

  const AVENANTS = (["signer", "refuser"] as const).flatMap((action, i) => [
    { titre: `[ISO-LIEN-${40 + i * 2}] suivi : le lien de A ne permet pas de ${action} un avenant de B`, action, cible: (b: Banc) => b.B },
    { titre: `[ISO-LIEN-${41 + i * 2}] suivi : le lien de A ne permet pas de ${action} un avenant de Exemple`, action, cible: (b: Banc) => b.rose },
  ]);
  it.each(AVENANTS)("$titre", async ({ action, cible }) => {
    const b = banc();
    const o = cible(b);
    const corps = action === "refuser" ? { note: "refus par un intrus" } : { nom: "Intrus", signature: `data:image/png;base64,${Buffer.alloc(800, 1).toString("base64")}` };
    const r = await appelerRoute("POST", `/api/public/suivi/${b.A.donnees.projectId}/${sig()}/avenant/${x.avenant[o.id]}/${action}`, { corps });
    expect(refuse(r), `statut ${r.status} ${r.texte.slice(0, 120)}`).toBe(true);
    const av = await prismaPourOrg(prisma, o.id).changeOrder.findUniqueOrThrow({ where: { id: x.avenant[o.id] }, select: { status: true, signedAt: true, refuseLe: true } });
    expect(av).toEqual({ status: "ENVOYE", signedAt: null, refuseLe: null });
  });

  const AUTRE_PROJET = [
    { titre: "[ISO-LIEN-44] suivi : la signature du lien de A ne vaut pas pour le projet de B (photo)", methode: "GET" as const, chemin: (b: Banc) => `/api/public/suivi/${b.B.donnees.projectId}/${sig()}/photo/${x.photo[b.B.id]}` },
    { titre: "[ISO-LIEN-45] suivi : la signature du lien de A ne vaut pas pour le projet de Exemple (permission portfolio)", methode: "POST" as const, chemin: (b: Banc) => `/api/public/suivi/${b.rose.donnees.projectId}/${sig()}/portfolio`, corps: { permis: true } },
    { titre: "[ISO-LIEN-46] suivi : une signature altérée d'un caractère = introuvable", methode: "GET" as const, chemin: (b: Banc) => `/api/public/suivi/${b.A.donnees.projectId}/${altere(sig())}/photo/${x.photo[b.A.id]}` },
  ];
  it.each(AUTRE_PROJET)("$titre", async ({ methode, chemin, corps }) => {
    const b = banc();
    const r = await appelerRoute(methode, chemin(b), { corps });
    expect(refuse(r), `statut ${r.status}`).toBe(true);
  });
});

// ── 5. Facture, vidéo ───────────────────────────────────────────────────────────

describe("ISO-LIEN : facture et vidéo de A", () => {
  const CAS = [
    { titre: "[ISO-LIEN-47] facture : la signature du lien d'une facture de A ne vaut pas pour une facture de B", chemin: (b: Banc) => `/api/public/facture/${b.B.donnees.invoiceId}/${signInvoiceToken(b.A.donnees.invoiceId)}` },
    { titre: "[ISO-LIEN-48] facture : la signature du lien d'une facture de A ne vaut pas pour une facture de Exemple", chemin: (b: Banc) => `/api/public/facture/${b.rose.donnees.invoiceId}/${signInvoiceToken(b.A.donnees.invoiceId)}` },
    { titre: "[ISO-LIEN-49] facture : une signature altérée d'un caractère = refusé", chemin: (b: Banc) => `/api/public/facture/${b.A.donnees.invoiceId}/${altere(signInvoiceToken(b.A.donnees.invoiceId))}` },
    { titre: "[ISO-LIEN-50] vidéo de rencontre : la signature du lien d'un lead de A ne vaut pas pour un lead de B", chemin: (b: Banc) => `/api/public/rencontre/${b.B.donnees.leadId}/${sigDe(lienVideoRencontre(b.A.donnees.leadId))}/video` },
    { titre: "[ISO-LIEN-51] vidéo de rencontre : la signature du lien d'un lead de A ne vaut pas pour un lead de Exemple", chemin: (b: Banc) => `/api/public/rencontre/${b.rose.donnees.leadId}/${sigDe(lienVideoRencontre(b.A.donnees.leadId))}/poster` },
  ];
  it.each(CAS)("$titre", async ({ chemin }) => {
    const r = await appelerRoute("GET", chemin(banc()));
    expect(refuse(r), `statut ${r.status}`).toBe(true);
  });
});

// ── 6. Flux iCal ────────────────────────────────────────────────────────────────

describe("ISO-LIEN : flux iCal par organisation", () => {
  it("[ISO-LIEN-52] le flux iCal de B ne contient que l'agenda de B (aucun RDV de A ni de Exemple)", async () => {
    const b = banc();
    const t = await enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () => getCalendarToken());
    const r = await appelerRoute("GET", `/api/calendar/${t}.ics`);
    expect(r.status, r.texte.slice(0, 160)).toBe(200);
    expect(r.texte).toContain(b.B.marqueur);
    expect(sansMarqueur(r, b.A.marqueur, b.rose.marqueur)).toBe(true);
  });

  it("[ISO-LIEN-53] un jeton iCal altéré d'un caractère = refusé", async () => {
    const b = banc();
    const t = await enTantQue(b.B.utilisateurs.proprietaire, b.B.id, () => getCalendarToken());
    const r = await appelerRoute("GET", `/api/calendar/${altere(t)}.ics`);
    expect(r.status).toBe(401);
    expect(sansMarqueur(r, b.A.marqueur, b.B.marqueur, b.rose.marqueur)).toBe(true);
  });

  it("[ISO-LIEN-54] après régénération par A, l'ancien jeton iCal de A ne sert plus rien", async () => {
    const b = banc();
    const ancien = await enTantQue(b.A.utilisateurs.proprietaire, b.A.id, () => getCalendarToken());
    const nouveau = await enTantQue(b.A.utilisateurs.proprietaire, b.A.id, () => regenererCalendarToken());
    const r = await appelerRoute("GET", `/api/calendar/${ancien}.ics`);
    expect(r.status).toBe(401);
    const ok = await appelerRoute("GET", `/api/calendar/${nouveau}.ics`);
    expect(ok.status).toBe(200);
    expect(ok.texte).toContain(b.A.marqueur);
    expect(sansMarqueur(ok, b.B.marqueur, b.rose.marqueur)).toBe(true);
  });
});

// ── 7. Portail : lien d'activation ──────────────────────────────────────────────

describe("ISO-LIEN : lien d'activation du portail d'un sous-traitant de A", () => {
  it("[ISO-LIEN-55] le jeton d'activation est rangé dans A (ni chez Exemple ni chez B) et ne vise que le compte de A", async () => {
    const b = banc();
    const avant = { rose: await prismaPourOrg(prisma, b.rose.id).jetonActivation.count(), B: await prismaPourOrg(prisma, b.B.id).jetonActivation.count() };
    const { jeton: j } = await creerJeton(b.A.utilisateurs.sousTraitant.id);
    expect((await compteDuJeton(j))?.userId).toBe(b.A.utilisateurs.sousTraitant.id);
    expect(await prismaPourOrg(prisma, b.rose.id).jetonActivation.count()).toBe(avant.rose);
    expect(await prismaPourOrg(prisma, b.B.id).jetonActivation.count()).toBe(avant.B);
  });

  it("[ISO-LIEN-56] un jeton d'activation altéré d'un caractère = introuvable", async () => {
    const b = banc();
    const { jeton: j } = await creerJeton(b.A.utilisateurs.sousTraitant.id);
    expect(await compteDuJeton(altere(j))).toBeNull();
  });

  it("[ISO-LIEN-57] un jeton d'activation expiré (72 h) = refusé", async () => {
    const b = banc();
    const { jeton: j } = await creerJeton(b.A.utilisateurs.sousTraitant.id);
    expect(await compteDuJeton(j, new Date(Date.now() + DUREE_JETON_MS + 60_000))).toBeNull();
  });

  it("[ISO-LIEN-58] un jeton d'activation déjà utilisé (ou remplacé) = refusé, et l'activation n'écrit rien chez Exemple", async () => {
    const b = banc();
    const premier = (await creerJeton(b.A.utilisateurs.sousTraitant.id)).jeton;
    const second = (await creerJeton(b.A.utilisateurs.sousTraitant.id)).jeton;
    expect(await compteDuJeton(premier), "un nouveau lien invalide l'ancien").toBeNull();
    const journalOperatrice = await prismaPourOrg(prisma, b.rose.id).auditLog.count();
    // Page publique d'activation : aucune session, aucune organisation imposée.
    const r = await enTantQue(null, null, () => activerCompte(second, "mot-de-passe-du-banc-123"));
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(await enTantQue(null, null, () => compteDuJeton(second))).toBeNull();
    expect(await prismaPourOrg(prisma, b.rose.id).auditLog.count(), "l'activation d'un compte de A n'écrit rien au journal de Exemple").toBe(journalOperatrice);
  });
});

// ── 8. Liens signés sans fin (C7) ───────────────────────────────────────────────

const TROIS_ANS = 3 * 365 * 86_400_000;
const LIENS_SIGNES: { titre: string; signer: (b: Banc) => string; verifier: (b: Banc, sig: string) => boolean }[] = [
  { titre: "soumission", signer: (b) => signQuoteToken(b.A.donnees.quoteId), verifier: (b, s) => verifyQuoteToken(b.A.donnees.quoteId, s) },
  { titre: "suivi de projet", signer: (b) => signProjectToken(b.A.donnees.projectId), verifier: (b, s) => verifyProjectToken(b.A.donnees.projectId, s) },
  { titre: "facture", signer: (b) => signInvoiceToken(b.A.donnees.invoiceId), verifier: (b, s) => verifyInvoiceToken(b.A.donnees.invoiceId, s) },
  { titre: "partenaire", signer: (b) => signerPartenaire(b.A.donnees.clientId), verifier: (b, s) => verifierPartenaire(b.A.donnees.clientId, s) },
  { titre: "entente de partenaire", signer: (b) => signatureEntente(b.A.donnees.clientId), verifier: (b, s) => verifierSignatureEntente(b.A.donnees.clientId, s) },
  { titre: "« Vos tarifs » d'un sous-traitant", signer: (b) => signerSousTraitant(b.A.donnees.sousTraitantId), verifier: (b, s) => verifierSousTraitant(b.A.donnees.sousTraitantId, s) },
  { titre: "réservation de RDV", signer: (b) => sigDe(lienRdv(b.A.donnees.leadId, "visite")), verifier: (b, s) => lienRdvValide(b.A.donnees.leadId, "visite", s) },
  { titre: "vidéo de rencontre", signer: (b) => sigDe(lienVideoRencontre(b.A.donnees.leadId)), verifier: (b, s) => lienVideoValide(b.A.donnees.leadId, s) },
  { titre: "désabonnement de l'infolettre", signer: (b) => sigDe(lienDesabonnement("client", b.A.donnees.clientId)), verifier: (b, s) => lienDesabonnementValide("client", b.A.donnees.clientId, s) },
  { titre: "demande de prix à un fournisseur", signer: (b) => signerDemande(b.A.donnees.clientId), verifier: (b, s) => verifierDemande(b.A.donnees.clientId, s) },
];

describe("ISO-LIEN : liens signés HMAC — expiration voulue (constat C7, attendu ROUGE)", () => {
  // Constat connu, reporté par décision du 2026-12-19 (lot 10 du rapport) : test laissé ROUGE et visible (pas de skip).
  it.each(LIENS_SIGNES.map((l, i) => ({ ...l, titre: `[ISO-LIEN-${59 + i}] lien signé (${l.titre}) de A : un lien émis il y a 3 ans ne vaut plus (expiration ou révocation possible)` })))("$titre", ({ signer, verifier }) => {
    const b = banc();
    const sig = signer(b);
    expect(verifier(b, sig), "contrôle : le lien vaut aujourd'hui").toBe(true);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(Date.now() + TROIS_ANS));
      expect(verifier(b, sig), "le même lien, 3 ans plus tard").toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
