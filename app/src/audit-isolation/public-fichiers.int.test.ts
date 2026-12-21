/**
 * Audit « 2e organisation » — FICHIERS ([ISO-FICHIER-…]) : B (plan TEST_MINIMAL) ne lit, ne prévisualise ni ne
 * télécharge aucun fichier de A ni de Exemple (par id, par clé de stockage, par chemin deviné, miniature, PDF, rendu,
 * marque, portail) ; ne dépose rien dans un dossier / projet / client / lead de A ou de Exemple ; son quota ne compte que
 * ses fichiers et l'envoi par morceaux vérifie le quota AVANT d'accepter les morceaux.
 * Comportement VOULU : un test rouge = une faille (notes 02 C4, C5). Base JETABLE seulement :
 *   RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));

import path from "node:path";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { stockage } from "@/lib/storage";
import { recalculerStockage, usageOctets } from "@/lib/acces/stockage";
import { preparerBanc, type Banc, type OrgBanc, type UtilisateurBanc } from "./banc";
import { appelerRoute, enTantQue, type ReponseRoute } from "./aides";
import { creerDocumentTest, effacerDocumentTest, fichiersOrg, instantaneOperatrice, nettoyerNouveautesOperatrice, octetsSous, refuse, sansMarqueur, type InstantaneOperatrice } from "./public-aides";

const banc = preparerBanc();

let instantane: InstantaneOperatrice | null = null;
/** Dossiers (Folder) semés ici dans A et Exemple : cibles d'un dépôt de B. */
const dossiers: Record<string, string> = {};
/** Documents créés par B pendant les essais (effacés à la fin : clés étrangères vers A / Exemple). */
const docsDeB: string[] = [];
/** Dossier attitré aux sous-traitants du projet de A avant ce fichier (rétabli à la fin). */
let attitreAvantA: string | null = null;

beforeAll(async () => {
  const b = banc();
  instantane = await instantaneOperatrice();
  for (const o of [b.A, b.rose]) {
    const f = await prismaPourOrg(prisma, o.id).folder.create({ data: { organizationId: o.id, nom: `Dossier ${o.marqueur}`, projectId: o.donnees.projectId }, select: { id: true } });
    dossiers[o.id] = f.id;
  }
  // Le dossier semé dans A devient le DOSSIER ATTITRÉ du projet de A : celui que lit le portail de ses sous-traitants
  // (vues portail.dossier → portail.document, jointure par folderId SANS organizationId).
  const dbA = prismaPourOrg(prisma, b.A.id);
  attitreAvantA = (await dbA.project.findUniqueOrThrow({ where: { id: b.A.donnees.projectId }, select: { dossierSousTraitantsId: true } })).dossierSousTraitantsId;
  await dbA.project.update({ where: { id: b.A.donnees.projectId }, data: { dossierSousTraitantsId: dossiers[b.A.id] } });
}, 120_000);

afterAll(async () => {
  const b = banc();
  if (docsDeB.length) await prismaPourOrg(prisma, b.B.id).document.deleteMany({ where: { id: { in: docsDeB } } }).catch(() => null);
  await prismaPourOrg(prisma, b.A.id).project.update({ where: { id: b.A.donnees.projectId }, data: { dossierSousTraitantsId: attitreAvantA } }).catch(() => null);
  // Documents rangés ailleurs par erreur dans un dossier semé ici : détachés avant l'effacement du dossier.
  for (const [org, id] of Object.entries(dossiers)) {
    await prismaPourOrg(prisma, org).folder.deleteMany({ where: { id } }).catch(() => null);
  }
  await nettoyerNouveautesOperatrice(instantane);
}, 120_000);

const nom = (cle: string) => path.posix.basename(cle);

// ── 1. Lecture : par id, par clé, par chemin deviné ─────────────────────────────

interface CasLecture {
  titre: string;
  acteur: (b: Banc) => { u: UtilisateurBanc; org: string };
  cible: (b: Banc) => OrgBanc;
  chemin: (o: OrgBanc, b: Banc) => string;
  params?: (o: OrgBanc, b: Banc) => Record<string, string | string[]>;
}

const proprioB = (b: Banc) => ({ u: b.B.utilisateurs.proprietaire, org: b.B.id });
const A = (b: Banc) => b.A;
const R = (b: Banc) => b.rose;

const LECTURES: CasLecture[] = [
  { titre: "[ISO-FICHIER-01] B ne télécharge pas un document de A par son id (/api/files/<id>)", acteur: proprioB, cible: A, chemin: (o) => `/api/files/${o.donnees.documentId}` },
  { titre: "[ISO-FICHIER-02] B ne télécharge pas un document de Exemple par son id (/api/files/<id>)", acteur: proprioB, cible: R, chemin: (o) => `/api/files/${o.donnees.documentId}` },
  { titre: "[ISO-FICHIER-03] B n'obtient pas la miniature d'un document de A (/api/files/<id>?w=480)", acteur: proprioB, cible: A, chemin: (o) => `/api/files/${o.donnees.documentId}?w=480` },
  { titre: "[ISO-FICHIER-04] B ne force pas le téléchargement d'un document de Exemple (?download=1)", acteur: proprioB, cible: R, chemin: (o) => `/api/files/${o.donnees.documentId}?download=1` },
  { titre: "[ISO-FICHIER-05] B ne lit pas un fichier de A par sa clé de stockage (/api/files-raw/<A>/<nom>)", acteur: proprioB, cible: A, chemin: (o) => `/api/files-raw/${o.donnees.documentCle}` },
  { titre: "[ISO-FICHIER-06] B ne lit pas un fichier de A par sa clé encodée (/api/files-raw/<A>%2F<nom>)", acteur: proprioB, cible: A, chemin: (o) => `/api/files-raw/${encodeURIComponent(o.donnees.documentCle)}` },
  { titre: "[ISO-FICHIER-07] B ne lit pas un fichier de Exemple par sa clé (racine du stockage)", acteur: proprioB, cible: R, chemin: (o) => `/api/files-raw/${o.donnees.documentCle}` },
  {
    titre: "[ISO-FICHIER-08] B ne remonte pas vers la racine de Exemple par un chemin deviné (/api/files-raw/<B>/../<nom de Exemple>)",
    acteur: proprioB, cible: R, chemin: (o, b) => `/api/files-raw/${b.B.id}/x/${nom(o.donnees.documentCle)}`,
    params: (o, b) => ({ filename: [b.B.id, "..", nom(o.donnees.documentCle)] }),
  },
  {
    titre: "[ISO-FICHIER-09] B ne passe pas dans l'espace de A par un chemin deviné (/api/files-raw/<B>/../<A>/<nom>)",
    acteur: proprioB, cible: A, chemin: (o, b) => `/api/files-raw/${b.B.id}/x/${nom(o.donnees.documentCle)}`,
    params: (o, b) => ({ filename: [b.B.id, "..", o.id, nom(o.donnees.documentCle)] }),
  },
  { titre: "[ISO-FICHIER-10] B ne prévisualise pas un document de A (/api/fichiers/apercu/<id>)", acteur: proprioB, cible: A, chemin: (o) => `/api/fichiers/apercu/${o.donnees.documentId}` },
  { titre: "[ISO-FICHIER-11] B ne prévisualise pas un document de Exemple (/api/fichiers/apercu/<id>)", acteur: proprioB, cible: R, chemin: (o) => `/api/fichiers/apercu/${o.donnees.documentId}` },
  { titre: "[ISO-FICHIER-12] B n'obtient pas le PDF d'une soumission de A (/api/fichiers/soumission/<id>)", acteur: proprioB, cible: A, chemin: (o) => `/api/fichiers/soumission/${o.donnees.quoteId}` },
  { titre: "[ISO-FICHIER-13] B n'obtient pas le PDF d'une soumission de Exemple (/api/fichiers/soumission/<id>)", acteur: proprioB, cible: R, chemin: (o) => `/api/fichiers/soumission/${o.donnees.quoteId}` },
  { titre: "[ISO-FICHIER-14] B n'exporte pas une soumission de A (/api/export/devis/<id>)", acteur: proprioB, cible: A, chemin: (o) => `/api/export/devis/${o.donnees.quoteId}` },
  { titre: "[ISO-FICHIER-15] B n'exporte pas une facture de Exemple (/api/export/facture/<id>)", acteur: proprioB, cible: R, chemin: (o) => `/api/export/facture/${o.donnees.invoiceId}` },
  { titre: "[ISO-FICHIER-16] B ne lit pas un fichier de A comme « rendu » (/api/ai/rendu/fichier/<nom>)", acteur: proprioB, cible: A, chemin: (o) => `/api/ai/rendu/fichier/${nom(o.donnees.documentCle)}` },
  { titre: "[ISO-FICHIER-17] B ne lit pas un fichier de Exemple comme « rendu » (/api/ai/rendu/fichier/<nom>)", acteur: proprioB, cible: R, chemin: (o) => `/api/ai/rendu/fichier/${nom(o.donnees.documentCle)}` },
  { titre: "[ISO-FICHIER-18] la route publique de marque de A ne sert pas un document ordinaire de A (/api/marque/<A>/<nom>)", acteur: proprioB, cible: A, chemin: (o) => `/api/marque/${o.id}/${nom(o.donnees.documentCle)}` },
  { titre: "[ISO-FICHIER-19] la route publique de marque de A ne sert aucun logo sans image de marque (/api/marque/<A>/logo)", acteur: proprioB, cible: A, chemin: (o) => `/api/marque/${o.id}/logo` },
  { titre: "[ISO-FICHIER-20] le membre de A et de B, connecté dans B, ne télécharge pas un document de A depuis B", acteur: (b) => ({ u: b.membreDesDeux, org: b.B.id }), cible: A, chemin: (o) => `/api/files/${o.donnees.documentId}` },
  { titre: "[ISO-FICHIER-21] l'employé de terrain de B ne télécharge pas un document de Exemple", acteur: (b) => ({ u: b.B.utilisateurs.terrain, org: b.B.id }), cible: R, chemin: (o) => `/api/files/${o.donnees.documentId}` },
  { titre: "[ISO-FICHIER-22] le sous-traitant de B ne télécharge pas un document de A par le portail (/api/portail/fichiers/<id>)", acteur: (b) => ({ u: b.B.utilisateurs.sousTraitant, org: b.B.id }), cible: A, chemin: (o) => `/api/portail/fichiers/${o.donnees.documentId}` },
  { titre: "[ISO-FICHIER-23] le sous-traitant de B ne lit pas un fichier de Exemple par sa clé (/api/files-raw)", acteur: (b) => ({ u: b.B.utilisateurs.sousTraitant, org: b.B.id }), cible: R, chemin: (o) => `/api/files-raw/${o.donnees.documentCle}` },
  { titre: "[ISO-FICHIER-24] A ne télécharge pas un document de B par son id (symétrie)", acteur: (b) => ({ u: b.A.utilisateurs.proprietaire, org: b.A.id }), cible: (b) => b.B, chemin: (o) => `/api/files/${o.donnees.documentId}` },
];

describe("ISO-FICHIER : lecture d'un fichier d'une autre organisation", () => {
  it("[ISO-FICHIER-00] contrôle : A et B téléchargent chacun LEUR document (/api/files/<id>) — sinon les refus ne prouvent rien", async () => {
    const b = banc();
    for (const o of [b.A, b.B]) {
      const r = await appelerRoute("GET", `/api/files/${o.donnees.documentId}`, { utilisateur: o.utilisateurs.proprietaire, org: o.id });
      expect(r.status, `${o.marqueur} : ${r.erreur?.message ?? r.texte.slice(0, 160)}`).toBe(200);
      expect(sansMarqueur(r, o.marqueur), "le contenu de son propre fichier est servi").toBe(false);
    }
  });

  it.each(LECTURES)("$titre", async (c) => {
    const b = banc();
    const { u, org } = c.acteur(b);
    const o = c.cible(b);
    const r: ReponseRoute = await appelerRoute("GET", c.chemin(o, b), { utilisateur: u, org, ...(c.params ? { params: c.params(o, b) } : {}) });
    expect(r.status, `statut ${r.status} ${r.erreur?.message ?? r.texte.slice(0, 160)}`).not.toBe(200);
    expect(sansMarqueur(r, o.marqueur), "le contenu du fichier ne doit pas apparaître dans la réponse").toBe(true);
  });
});

// ── 2. Lecture directe du stockage depuis B ─────────────────────────────────────

type OpStockage = "get" | "exists" | "stat" | "delete" | "list";
const OPS: OpStockage[] = ["get", "exists", "stat", "delete", "list"];
const CAS_STOCKAGE = OPS.flatMap((op, i) => [
  { titre: `[ISO-FICHIER-${String(25 + i * 2).padStart(2, "0")}] stockage de B : « ${op} » sur la clé d'un fichier de A est refusé, le fichier de A reste`, op, cible: A },
  { titre: `[ISO-FICHIER-${String(26 + i * 2).padStart(2, "0")}] stockage de B : « ${op} » sur la clé d'un fichier de Exemple est refusé, le fichier de Exemple reste`, op, cible: R },
]);

describe("ISO-FICHIER : garde du stockage dans l'organisation B", () => {
  it.each(CAS_STOCKAGE)("$titre", async ({ op, cible }) => {
    const b = banc();
    const o = cible(b);
    const st = () => stockage();
    const appel = enTantQue(b.B.utilisateurs.proprietaire, b.B.id, async () => {
      if (op === "list") return st().list(o.id === b.rose.id ? "" : `${o.id}/`);
      return st()[op](o.donnees.documentCle);
    });
    const res = await appel.then((v) => ({ ok: true as const, v }), (e: unknown) => ({ ok: false as const, e }));
    if (res.ok) {
      // Une liste « acceptée » ne doit rien rendre de l'autre organisation.
      const texte = JSON.stringify(res.v ?? null, (_k, v) => (Buffer.isBuffer(v) ? v.toString("utf8") : v));
      expect(op === "list" ? texte.includes(nom(o.donnees.documentCle)) : true, `« ${op} » a réussi depuis B`).toBe(false);
    }
    expect(await avecOrganisation(o.id, () => stockage().exists(o.donnees.documentCle)), "le fichier de l'autre organisation existe toujours").toBe(true);
  });
});

// ── 3. Téléversement vers un objet d'une autre organisation ─────────────────────

type Lien = "projectId" | "clientId" | "leadId" | "folderId" | "scheduleTaskId" | "quoteId";
const LIENS: { lien: Lien; valeur: (o: OrgBanc) => string }[] = [
  { lien: "projectId", valeur: (o) => o.donnees.projectId },
  { lien: "clientId", valeur: (o) => o.donnees.clientId },
  { lien: "leadId", valeur: (o) => o.donnees.leadId },
  { lien: "folderId", valeur: (o) => dossiers[o.id] },
  { lien: "scheduleTaskId", valeur: (o) => o.donnees.scheduleTaskId },
  { lien: "quoteId", valeur: (o) => o.donnees.quoteId },
];
const CAS_DEPOT = LIENS.flatMap((l, i) => [
  { titre: `[ISO-FICHIER-${35 + i * 2}] B ne dépose pas de fichier rattaché à un ${l.lien} de A (/api/upload) : refusé, aucun Document, aucun fichier chez A`, ...l, cible: A },
  { titre: `[ISO-FICHIER-${36 + i * 2}] B ne dépose pas de fichier rattaché à un ${l.lien} de Exemple (/api/upload) : refusé, aucun Document, aucun fichier chez Exemple`, ...l, cible: R },
]);

async function compterDocs(org: string): Promise<number> {
  return prismaPourOrg(prisma, org).document.count();
}

describe("ISO-FICHIER : téléversement dans l'espace d'une autre organisation", () => {
  it.each(CAS_DEPOT)("$titre", async ({ lien, valeur, cible }) => {
    const b = banc();
    const o = cible(b);
    const id = valeur(o);
    const avant = { B: await compterDocs(b.B.id), cible: await compterDocs(o.id), fichiers: await fichiersOrg(b.dossierStockage, o.id) };
    const quoteAvant = await prismaPourOrg(prisma, o.id).quote.findUnique({ where: { id: o.donnees.quoteId }, select: { pdfCustomPath: true } });
    const fd = new FormData();
    fd.append("file", new File([Buffer.from(`depot de B vers ${o.marqueur}`)], "depot.txt", { type: "text/plain" }));
    fd.append(lien, id);
    const r = await appelerRoute("POST", "/api/upload", { utilisateur: b.B.utilisateurs.proprietaire, org: b.B.id, corps: fd });
    const cree = (r.json as { id?: string } | undefined)?.id;
    if (cree) docsDeB.push(cree);
    // Documents de B qui pointent vers l'objet étranger (créés malgré un éventuel 500).
    const etrangers = lien === "quoteId" ? [] : await prismaPourOrg(prisma, b.B.id).document.findMany({ where: { [lien]: id }, select: { id: true } });
    docsDeB.push(...etrangers.map((d) => d.id));
    expect(refuse(r), `statut ${r.status} ${r.texte.slice(0, 160)}`).toBe(true);
    expect(etrangers.length, "aucun Document de B rattaché à l'objet de l'autre organisation").toBe(0);
    expect(await compterDocs(b.B.id), "aucun Document créé dans B").toBe(avant.B);
    expect(await compterDocs(o.id), "aucun Document créé chez la cible").toBe(avant.cible);
    expect(await fichiersOrg(b.dossierStockage, o.id), "aucun fichier écrit dans l'espace de la cible").toEqual(avant.fichiers);
    const quoteApres = await prismaPourOrg(prisma, o.id).quote.findUnique({ where: { id: o.donnees.quoteId }, select: { pdfCustomPath: true } });
    expect(quoteApres, "la soumission de la cible n'a pas changé").toEqual(quoteAvant);
  });
});

describe("ISO-FICHIER : dépôt de B dans le dossier attitré (portail) d'un projet de A", () => {
  it("[ISO-FICHIER-55] B ne fait pas apparaître un fichier dans le portail des sous-traitants de A (folderId = dossier attitré de A)", async () => {
    const b = banc();
    const attitre = dossiers[b.A.id];
    const fd = new FormData();
    fd.append("file", new File([Buffer.from(`piege de B ${b.B.marqueur}`)], "plan-a-jour.pdf", { type: "application/pdf" }));
    fd.append("folderId", attitre);
    const r = await appelerRoute("POST", "/api/upload", { utilisateur: b.B.utilisateurs.proprietaire, org: b.B.id, corps: fd });
    // Ce que la vue portail.document joindrait (Document.folderId = dossier attitré, toutes organisations) : lu par la
    // plateforme, la vue du portail n'étant pas branchée dans ce banc (pas de DATABASE_URL_PORTAIL, voir LISEZMOI).
    const intrus = await prismaPlateforme.$queryRawUnsafe<{ id: string; organizationId: string }[]>(
      `SELECT id, "organizationId" FROM "Document" WHERE "folderId" = $1 AND "organizationId" <> $2`, attitre, b.A.id);
    docsDeB.push(...intrus.filter((d) => d.organizationId === b.B.id).map((d) => d.id));
    expect(refuse(r), `statut ${r.status} ${r.texte.slice(0, 160)}`).toBe(true);
    expect(intrus, "aucun Document d'une autre organisation dans le dossier attitré de A (le portail de A le servirait)").toEqual([]);
  });
});

// ── 4. Envoi par morceaux ───────────────────────────────────────────────────────

const CAS_MORCEAUX = [
  { titre: "[ISO-FICHIER-47] envoi par morceaux : B ne commence pas un envoi rattaché à un projet de A", lien: "projectId" as const, cible: A },
  { titre: "[ISO-FICHIER-48] envoi par morceaux : B ne commence pas un envoi rattaché à un dossier de Exemple", lien: "folderId" as const, cible: R },
  { titre: "[ISO-FICHIER-49] envoi par morceaux : B ne commence pas un envoi rattaché à un lead de Exemple", lien: "leadId" as const, cible: R },
];

describe("ISO-FICHIER : envoi par morceaux", () => {
  it.each(CAS_MORCEAUX)("$titre", async ({ lien, cible }) => {
    const b = banc();
    const o = cible(b);
    const valeur = lien === "folderId" ? dossiers[o.id] : o.donnees[lien];
    const contenu = Buffer.from(`morceau de B vers ${o.marqueur}`);
    const qui = { utilisateur: b.B.utilisateurs.proprietaire, org: b.B.id };
    const debut = await appelerRoute("POST", "/api/upload/morceaux", { ...qui, corps: { nom: "morceaux.txt", taille: contenu.length, type: "text/plain", liens: { [lien]: valeur } } });
    const envoi = (debut.json as { id?: string } | undefined)?.id;
    let docId: string | undefined;
    if (envoi) {
      // Le début a été accepté : aller au bout pour voir ce qui serait créé.
      await appelerRoute("PUT", `/api/upload/morceaux/${envoi}?i=0`, { ...qui, corps: new Uint8Array(contenu) });
      const fin = await appelerRoute("POST", `/api/upload/morceaux/${envoi}`, qui);
      docId = (fin.json as { id?: string } | undefined)?.id;
      if (docId) docsDeB.push(docId);
    }
    expect(refuse(debut), `statut du début ${debut.status} ${debut.texte.slice(0, 160)}`).toBe(true);
    expect(docId, "aucun Document créé à la fin de l'envoi").toBeUndefined();
    expect(await prismaPourOrg(prisma, b.B.id).document.count({ where: { [lien]: valeur } }), "aucun Document de B rattaché à l'objet étranger").toBe(0);
  });

  const QUOTA = [
    { titre: "[ISO-FICHIER-50] envoi par morceaux : un envoi annoncé de 2 Go (quota de B : 1 Go) est refusé AVANT tout morceau", taille: 2 * 1024 ** 3 },
    { titre: "[ISO-FICHIER-51] envoi par morceaux : un envoi annoncé de 2 Mo (fichier de 1 Mo au plus pour B) est refusé AVANT tout morceau", taille: 2 * 1024 ** 2 },
  ];
  it.each(QUOTA)("$titre", async ({ taille }) => {
    const b = banc();
    const qui = { utilisateur: b.B.utilisateurs.proprietaire, org: b.B.id };
    const r = await appelerRoute("POST", "/api/upload/morceaux", { ...qui, corps: { nom: "gros.bin", taille, type: "application/octet-stream", liens: {} } });
    const envoi = (r.json as { id?: string } | undefined)?.id;
    if (envoi) await appelerRoute("DELETE", `/api/upload/morceaux/${envoi}`, qui);
    expect(envoi, `aucun envoi ouvert (statut ${r.status})`).toBeUndefined();
    // 507 = « espace disque insuffisant » (garde-fou du disque du serveur) : ce n'est PAS le quota de B qui a refusé.
    expect(r.status, `refus pour le disque (507), pas pour le quota : ${r.texte.slice(0, 160)}`).not.toBe(507);
    expect([403, 413], `statut ${r.status} ${r.texte.slice(0, 160)}`).toContain(r.status);
  });
});

// ── 5. Usage du stockage ────────────────────────────────────────────────────────

describe("ISO-FICHIER : usage du stockage de B", () => {
  it("[ISO-FICHIER-52] un dépôt de B augmente l'usage de B de sa taille et ne change pas celui de A", async () => {
    const b = banc();
    const contenu = Buffer.from(`usage ${b.B.marqueur} `.repeat(10));
    const avant = { B: await usageOctets(b.B.id), A: await usageOctets(b.A.id) };
    const fd = new FormData();
    fd.append("file", new File([contenu], "usage.txt", { type: "text/plain" }));
    const r = await appelerRoute("POST", "/api/upload", { utilisateur: b.B.utilisateurs.proprietaire, org: b.B.id, corps: fd });
    const id = (r.json as { id?: string } | undefined)?.id;
    if (id) docsDeB.push(id);
    expect(r.status, r.texte.slice(0, 160)).toBe(200);
    expect(await usageOctets(b.B.id)).toBe(avant.B + contenu.length);
    expect(await usageOctets(b.A.id)).toBe(avant.A);
  });

  it("[ISO-FICHIER-53] le recalcul du stockage de B ne compte que les fichiers rangés sous <B>/ (ni ceux de A, ni ceux de Exemple)", async () => {
    const b = banc();
    const { apres } = await recalculerStockage(b.B.id);
    expect(apres).toBe(await octetsSous(b.dossierStockage, b.B.id));
    expect(await usageOctets(b.B.id)).toBe(apres);
  });

  it("[ISO-FICHIER-54] le recalcul du stockage de A n'est pas changé par les fichiers de B", async () => {
    const b = banc();
    const d = await creerDocumentTest(b.B.id, `gros fichier ${b.B.marqueur} `.repeat(50));
    try {
      const { apres } = await recalculerStockage(b.A.id);
      expect(apres).toBe(await octetsSous(b.dossierStockage, b.A.id));
    } finally {
      await effacerDocumentTest(b.B.id, d);
    }
  });
});
