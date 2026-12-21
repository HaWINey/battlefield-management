/**
 * Audit « 2e organisation » — MODE STRICT du repli (ORG_REPLI_OPERATRICE=strict, constat M3) [ISO-STRICT-…].
 * En strict, getOrgId() sans session ni organisation posée lève ContexteOrganisationManquant au lieu de rendre Exemple.
 * Ce fichier prouve que le CRM est prêt pour ce mode :
 *  1. une route À SESSION appelée SANS session répond 401 (session vérifiée AVANT la fonction du forfait / prismaOrg),
 *     jamais une erreur 500 ;
 *  2. les pages publiques partenaire / vidéo / partage et le PORTAIL d'un sous-traitant de B montrent l'identité de B
 *     (organisation de la LIGNE ou du COMPTE), et une ligne inconnue donne une page « Introuvable » neutre (404), sans
 *     erreur ni nom de Exemple.
 * Base JETABLE seulement : RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));
// Gabarit vidéo / pages publiques : next/font/local ne se charge pas sous vitest (police remplacée, rien d'autre).
vi.mock("next/font/local", () => ({ default: () => ({ variable: "police-test", className: "police-test", style: {} }) }));

import React from "react";
import { randomBytes } from "node:crypto";
import { isNotFoundError } from "next/dist/client/components/not-found";
import { prisma } from "@/lib/prisma";
import { ContexteOrganisationManquant, getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { getIdentite } from "@/lib/organisation/parametres";
import type { Identite } from "@/lib/organisation/identite";
import { signProjectToken } from "@/lib/public-link";
import { signerPartenaire } from "@/lib/partenaires/liens";
import { signatureEntente, signatureEnvoi } from "@/lib/partenaires/entente";
import { lienConsentement, lienReferer } from "@/lib/partenaires/reference";
import { lienVideoRencontre } from "@/lib/rencontre/video";
import { LOGO_SVG } from "@/app/soumission/marque/logo";
import { preparerBanc } from "./banc";
import { appelerRoute, enTantQue } from "./aides";
import { sigDe, textesArbre } from "./public-aides";

// Pages .tsx (JSX classique : React doit être visible).
(globalThis as unknown as { React: typeof React }).React = React;

const banc = preparerBanc();

let identiteOperatrice: Identite;
let modeAvant: string | undefined;
const y = { referrer: "", entente: "", partage: "" };
const INCONNU = `zz-inconnu-${randomBytes(6).toString("hex")}`;

beforeAll(async () => {
  modeAvant = process.env.ORG_REPLI_OPERATRICE;
  process.env.ORG_REPLI_OPERATRICE = "strict";
  const b = banc();
  identiteOperatrice = await getIdentite(b.rose.id);
  const db = prismaPourOrg(prisma, b.B.id);
  const m = b.B.marqueur;
  y.referrer = (await db.referrer.create({ data: { organizationId: b.B.id, nom: `Partenaire ${m}`, type: "Courtier", email: `partenaire-strict-${b.suffixe}@test.local` }, select: { id: true } })).id;
  y.entente = (await db.ententePartenaire.create({ data: { organizationId: b.B.id, referrerId: y.referrer, modele: "courtiers" }, select: { id: true } })).id;
  // Lien de partage de B RÉVOQUÉ : la page dit « ce lien n'est plus valide » au nom de B.
  y.partage = randomBytes(24).toString("base64url");
  await db.partageFichier.create({ data: { organizationId: b.B.id, jeton: y.partage, documentId: b.B.donnees.documentId, revoqueLe: new Date() } });
});

afterAll(async () => {
  const b = banc();
  const db = prismaPourOrg(prisma, b.B.id);
  await db.partageFichier.deleteMany({ where: { jeton: y.partage } }).catch(() => undefined);
  await db.ententePartenaire.deleteMany({ where: { id: y.entente } }).catch(() => undefined);
  await db.referrer.deleteMany({ where: { id: y.referrer } }).catch(() => undefined);
  if (modeAvant === undefined) delete process.env.ORG_REPLI_OPERATRICE;
  else process.env.ORG_REPLI_OPERATRICE = modeAvant;
});

function traceDeOperatrice(texte: string): string | null {
  const i = identiteOperatrice;
  const bas = texte.toLowerCase();
  if (i.nom && bas.includes(i.nom.toLowerCase())) return `nom « ${i.nom} »`;
  if (bas.includes("exemple-construction")) return "site exemple-construction";
  if (texte.includes(LOGO_SVG)) return "logo OPERATRICE";
  return null;
}

/** Rend une page sans session : texte, ou « introuvable » (notFound), ou l'erreur levée. */
async function rendre(page: () => Promise<unknown>): Promise<{ texte: string; introuvable: boolean; erreur: unknown }> {
  try {
    return { texte: await enTantQue(null, null, async () => textesArbre(await page())), introuvable: false, erreur: null };
  } catch (e) {
    return { texte: "", introuvable: isNotFoundError(e), erreur: isNotFoundError(e) ? null : e };
  }
}

describe("ISO-STRICT : le mode strict est bien actif dans ce fichier", () => {
  it("[ISO-STRICT-00] sans session ni organisation posée, getOrgId() lève (aucun repli sur Exemple)", async () => {
    await expect(enTantQue(null, null, () => getOrgId())).rejects.toBeInstanceOf(ContexteOrganisationManquant);
  });
});

// ── 1. Routes à session appelées sans session : 401, jamais 500 ──────────────────────────────────────

const ROUTES: [string, string][] = [
  ["POST", "/api/ai/analyste"],
  ["POST", "/api/ai/comptable"],
  ["POST", "/api/ai/lead-scan"],
  ["POST", "/api/ai/marketing"],
  ["POST", "/api/ai/depense-scan"],
  ["POST", "/api/ai/rendu"],
  ["GET", "/api/ai/rendu/status?id=x"],
  ["GET", "/api/ai/rendu/fichier/x.png"],
  ["GET", "/api/chat/flux"],
  ["GET", "/api/configurateurs/zz-inconnu/caissons"],
  ["POST", "/api/devis/quick-create"],
  ["GET", "/api/estimations/carte?lat=46.8&lng=-71.2&zoom=20"],
  ["GET", "/api/export/compta/depenses"],
  ["GET", "/api/export/devis/zz-inconnu"],
  ["GET", "/api/export/facture/zz-inconnu"],
  ["GET", "/api/export/rapport/bilan"],
  ["GET", "/api/export/pointage"],
  ["POST", "/api/fiches/dossier"],
  ["GET", "/api/fiches/zz-inconnu/photos"],
  ["GET", "/api/historique/export"],
  ["GET", "/api/permis/export"],
  ["POST", "/api/timeclock/photo"],
  ["GET", "/api/timeclock/photo/zz/photo.jpg"],
  ["POST", "/api/fournisseurs/zz-inconnu/import"],
];

describe("ISO-STRICT : routes à session appelées SANS session", () => {
  it.each(ROUTES)("[ISO-STRICT-01] %s %s → 401 (session vérifiée avant le forfait), jamais 500", async (methode, chemin) => {
    const r = await appelerRoute(methode, chemin);
    expect(r.erreur?.message ?? null, `${methode} ${chemin}`).toBeNull();
    expect(r.status, `${methode} ${chemin} : ${r.texte.slice(0, 200)}`).toBe(401);
  });
});

// ── 2. Pages publiques d'une ligne de B : identité de B ; ligne inconnue : « Introuvable » neutre ───────────

describe("ISO-STRICT : pages publiques partenaire / vidéo / partage d'une ligne de B", () => {
  it("[ISO-STRICT-10] page « partenariat » d'un partenaire de B : nom de B (cadre compris), rien de Exemple", async () => {
    const b = banc();
    const { default: Page } = await import("@/app/partenaire/[id]/[sig]/page");
    const r = await rendre(() => Page({ params: { id: y.referrer, sig: signerPartenaire(y.referrer) } }));
    expect(r.erreur).toBeNull();
    expect(traceDeOperatrice(r.texte), r.texte.slice(0, 300)).toBeNull();
    expect(r.texte).toContain(b.B.nom);
  });

  it("[ISO-STRICT-11] page « référer un client » d'un partenaire de B : nom de B, rien de Exemple", async () => {
    const b = banc();
    const { default: Page } = await import("@/app/partenaire/referer/[rid]/[sig]/page");
    const r = await rendre(() => Page({ params: { rid: y.referrer, sig: sigDe(lienReferer(y.referrer)) } }));
    expect(r.erreur).toBeNull();
    expect(traceDeOperatrice(r.texte), r.texte.slice(0, 300)).toBeNull();
    expect(r.texte).toContain(b.B.nom);
  });

  it("[ISO-STRICT-12] page « se désabonner » d'un partenaire de B : nom de B, rien de Exemple", async () => {
    const b = banc();
    const { default: Page } = await import("@/app/partenaire/[id]/[sig]/desabonner/page");
    const r = await rendre(() => Page({ params: { id: y.referrer, sig: signerPartenaire(y.referrer) } }));
    expect(r.erreur).toBeNull();
    expect(traceDeOperatrice(r.texte), r.texte.slice(0, 300)).toBeNull();
    expect(r.texte).toContain(b.B.nom);
  });

  it("[ISO-STRICT-13] partenaire INCONNU : « Introuvable » (404), jamais une erreur ni Exemple", async () => {
    for (const charger of [
      async () => (await import("@/app/partenaire/[id]/[sig]/page")).default({ params: { id: INCONNU, sig: signerPartenaire(INCONNU) } }),
      async () => (await import("@/app/partenaire/referer/[rid]/[sig]/page")).default({ params: { rid: INCONNU, sig: sigDe(lienReferer(INCONNU)) } }),
      async () => (await import("@/app/partenaire/entente/[id]/[sig]/page")).default({ params: { id: INCONNU, sig: signatureEntente(INCONNU) } }),
      async () => (await import("@/app/partenaire/entente/envoyer/[rid]/[sig]/page")).default({ params: { rid: INCONNU, sig: signatureEnvoi(INCONNU) } }),
      async () => (await import("@/app/partenaire/consentement/[lid]/[sig]/page")).default({ params: { lid: INCONNU, sig: sigDe(lienConsentement(INCONNU)) } }),
      async () => (await import("@/app/rencontre/[leadId]/[sig]/page")).default({ params: { leadId: INCONNU, sig: sigDe(lienVideoRencontre(INCONNU)) } }),
    ]) {
      const r = await rendre(charger);
      expect(r.erreur).toBeNull();
      expect(r.introuvable).toBe(true);
    }
  });

  it("[ISO-STRICT-14] titres d'onglet (generateMetadata) d'une ligne de B : nom de B ; ligne inconnue : titre neutre, sans erreur", async () => {
    const b = banc();
    const lead = b.B.donnees.leadId;
    const projet = b.B.donnees.projectId;
    const cas: { nom: string; titre: (id: "B" | "inconnu") => Promise<unknown> }[] = [
      { nom: "consentement", titre: async (q) => { const id = q === "B" ? lead : INCONNU; return (await import("@/app/partenaire/consentement/[lid]/[sig]/page")).generateMetadata({ params: { lid: id, sig: sigDe(lienConsentement(id)) } }); } },
      { nom: "entente/envoyer", titre: async (q) => { const id = q === "B" ? y.referrer : INCONNU; return (await import("@/app/partenaire/entente/envoyer/[rid]/[sig]/page")).generateMetadata({ params: { rid: id, sig: signatureEnvoi(id) } }); } },
      { nom: "entente", titre: async (q) => { const id = q === "B" ? y.entente : INCONNU; return (await import("@/app/partenaire/entente/[id]/[sig]/page")).generateMetadata({ params: { id, sig: signatureEntente(id) } }); } },
      { nom: "referer", titre: async (q) => { const id = q === "B" ? y.referrer : INCONNU; return (await import("@/app/partenaire/referer/[rid]/[sig]/page")).generateMetadata({ params: { rid: id, sig: sigDe(lienReferer(id)) } }); } },
      { nom: "rencontre", titre: async (q) => { const id = q === "B" ? lead : INCONNU; return (await import("@/app/rencontre/[leadId]/[sig]/page")).generateMetadata({ params: { leadId: id, sig: sigDe(lienVideoRencontre(id)) } }); } },
      { nom: "suivi", titre: async (q) => { const id = q === "B" ? projet : INCONNU; return (await import("@/app/suivi/[id]/[sig]/page")).generateMetadata({ params: { id, sig: signProjectToken(id) } }); } },
    ];
    for (const c of cas) {
      const deB = JSON.stringify(await enTantQue(null, null, () => c.titre("B")));
      expect(deB, c.nom).toContain(b.B.nom);
      expect(traceDeOperatrice(deB), c.nom).toBeNull();
      const inconnu = JSON.stringify(await enTantQue(null, null, () => c.titre("inconnu")));
      expect(traceDeOperatrice(inconnu), `${c.nom} : ${inconnu}`).toBeNull();
      expect(inconnu, c.nom).not.toContain(b.B.nom);
    }
  });

  it("[ISO-STRICT-15] lien de partage de B révoqué : « plus valide » au nom de B ; jeton inconnu : message neutre, sans erreur", async () => {
    const b = banc();
    const { default: Page } = await import("@/app/partage/[jeton]/page");
    const deB = await rendre(() => Page({ params: { jeton: y.partage } }));
    expect(deB.erreur).toBeNull();
    expect(deB.texte).toContain(b.B.nom);
    expect(traceDeOperatrice(deB.texte), deB.texte.slice(0, 300)).toBeNull();
    const inconnu = await rendre(() => Page({ params: { jeton: randomBytes(24).toString("base64url") } }));
    expect(inconnu.erreur).toBeNull();
    expect(inconnu.texte).toMatch(/plus valide/);
    expect(traceDeOperatrice(inconnu.texte), inconnu.texte.slice(0, 300)).toBeNull();
  });
});

// ── 3. Portail d'un sous-traitant de B : organisation du COMPTE ───────────────────────────────────────────

describe("ISO-STRICT : portail des sous-traitants (compte de B)", () => {
  it("[ISO-STRICT-20] le gabarit du portail d'un sous-traitant de B affiche le nom de B, jamais celui de Exemple", async () => {
    const b = banc();
    const { default: GabaritPortail } = await import("@/app/(portail)/layout");
    // Banc : pas de DATABASE_URL_PORTAIL → état « fermé » ; le gabarit nomme quand même l'entreprise du COMPTE.
    const texte = await enTantQue(b.B.utilisateurs.sousTraitant, null, async () => textesArbre(await GabaritPortail({ children: null })));
    expect(traceDeOperatrice(texte), texte.slice(0, 300)).toBeNull();
    expect(texte).toContain(b.B.nom);
  });

  it("[ISO-STRICT-21] contrôle : le portail d'un sous-traitant de Exemple garde le nom de Exemple (comportement inchangé)", async () => {
    const b = banc();
    const { default: GabaritPortail } = await import("@/app/(portail)/layout");
    const texte = await enTantQue(b.rose.utilisateurs.sousTraitant, null, async () => textesArbre(await GabaritPortail({ children: null })));
    expect(texte).toContain(identiteOperatrice.nom);
  });
});
