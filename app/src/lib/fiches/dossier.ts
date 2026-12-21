/**
 * Dossier de plans (PDF client) — assemblage des données, SERVEUR seulement.
 *
 * ⚠️ AUCUN PRIX : ce module ne lit que le lead (nom, adresse), son client, ses fiches de
 * mesures et leurs variantes. Il n'importe RIEN des devis, soumissions, prix ou comptabilité.
 * Rien n'est stocké : le PDF est fabriqué à la demande et téléchargé directement.
 */

import { prismaOrg } from "@/lib/organisation/db";
import { FINIS, FINIS_DEFAUT, LIBELLE_CATEGORIE_FINI, type CategorieFini, type ChoixFinis, type Fini } from "./finis";
import { construireScene3d, type Scene3d } from "./scene-3d";
import { chargerFiche } from "./donnees";
import { chargerVariantes } from "./variantes-donnees";
import { finisDe, vueVariante } from "./variantes";
import { calculerPlan } from "./geometrie";
import { rendrePlanCalculeSvg } from "./plan-svg";
import { planPng } from "./plan-png";
import { mmEnTexte, type UniteAffichage } from "./unites";
import { nomElement, resumePiece, type ResumePiece } from "./dossier-resume";

export interface PagePlan {
  /** Identifie la page : « <fiche>:piece » (pièce existante) ou « <fiche>:<variante> ». */
  cle: string;
  titre: string;
  /** Quelques lignes courtes sous le titre (murs retirés, éléments proposés, finis…). */
  details: string[];
  png: Buffer;
  /** Scène 3D de la page — MÊME fonction que l'écran (construireScene3d) ; le navigateur ne fait que la dessiner. */
  scene: Scene3d;
  /** Finis à appliquer en 3D (ceux de la variante ; par défaut pour la pièce existante, comme à l'écran). */
  finis: ChoixFinis;
  /** Vues 3D, dans l'ordre de LEGENDES_VUES_3D (ensemble, intérieure, intérieure opposée), déjà RE-ENCODÉES par le serveur, en FORMAT_VUES_3D (PNG). Absent = aucune page 3D. */
  vues3d?: Buffer[];
}

export interface DonneesDossier {
  client: { nom: string; adresse: string | null };
  projet: string;
  date: string;
  pieces: ResumePiece[];
  plans: PagePlan[];
}

const MAX_DETAILS = 5;
const liste = (titre: string, items: string[], max = 4) =>
  items.length ? `${titre} : ${items.slice(0, max).join(", ")}${items.length > max ? ` et ${items.length - max} autre${items.length - max > 1 ? "s" : ""}` : ""}.` : null;

function adresse(a: { address: string | null; city: string | null; postalCode: string | null } | null | undefined): string | null {
  if (!a) return null;
  const morceaux = [a.address?.trim(), [a.city?.trim(), a.postalCode?.trim()].filter(Boolean).join(" ")].filter(Boolean);
  return morceaux.length ? morceaux.join(", ") : null;
}

/** Pour qui : un lead, ou un client (mêmes fiches que la carte Mesures de chaque page). */
export type CibleDossier = { leadId: string } | { clientId: string };

const ADRESSE = { address: true, city: true, postalCode: true } as const;

interface Entete {
  nom: string;
  /** Adresse des TRAVAUX : celle d'un lead d'où viennent les fiches, sinon celle du client. */
  adresse: string | null;
  projet: string | null;
  fiches: string[];
}

async function enteteLead(leadId: string): Promise<Entete | null> {
  const lead = await (await prismaOrg()).db.lead.findUnique({
    where: { id: leadId },
    select: {
      title: true, ...ADRESSE,
      client: { select: { name: true, ...ADRESSE } },
      contacts: { orderBy: { ordre: "asc" }, take: 1, select: { nom: true } },
      projects: { orderBy: { createdAt: "asc" }, take: 1, select: { name: true } },
      fichesPiece: { orderBy: { createdAt: "asc" }, select: { id: true } },
    },
  });
  if (!lead) return null;
  return {
    nom: lead.client?.name ?? lead.contacts[0]?.nom ?? lead.title,
    adresse: adresse(lead) ?? adresse(lead.client),
    projet: lead.projects[0]?.name ?? null,
    fiches: lead.fichesPiece.map((f) => f.id),
  };
}

async function enteteClient(clientId: string): Promise<Entete | null> {
  const client = await (await prismaOrg()).db.client.findUnique({
    where: { id: clientId },
    select: {
      name: true, ...ADRESSE,
      fichesPiece: {
        orderBy: { createdAt: "asc" },
        select: { id: true, project: { select: { name: true } }, lead: { select: { ...ADRESSE, projects: { orderBy: { createdAt: "asc" }, take: 1, select: { name: true } } } } },
      },
    },
  });
  if (!client) return null;
  // Les fiches d'un client viennent souvent de son lead : c'est là qu'est l'adresse du chantier.
  const adresseTravaux = client.fichesPiece.map((f) => adresse(f.lead)).find(Boolean) ?? null;
  const projet = client.fichesPiece.map((f) => f.project?.name ?? f.lead?.projects[0]?.name).find(Boolean) ?? null;
  return { nom: client.name, adresse: adresseTravaux ?? adresse(client), projet, fiches: client.fichesPiece.map((f) => f.id) };
}

/** null si le lead / client n'existe pas ; `pieces` vide s'il n'a aucune fiche. */
export async function preparerDossier(
  cible: CibleDossier,
  unite: UniteAffichage,
  /** imagesDesPlans = false : pas d'image des plans (étape « scènes » : seules les scènes 3D servent). */
  options: { imagesDesPlans?: boolean } = {},
): Promise<DonneesDossier | null> {
  const imagesDesPlans = options.imagesDesPlans !== false;
  /** Image du plan, seulement si elle servira (sinon un tampon vide, jamais utilisé). */
  const imagePlan = (fabriquer: () => string) => (imagesDesPlans ? planPng(fabriquer()) : Promise.resolve(Buffer.alloc(0)));
  const ent = "leadId" in cible ? await enteteLead(cible.leadId) : await enteteClient(cible.clientId);
  if (!ent) return null;

  const pieces: ResumePiece[] = [];
  const plans: PagePlan[] = [];
  // Deux fiches au même nom (ex. deux « Cuisine ») : numérotées pour qu'on les distingue.
  const vus = new Map<string, number>();
  for (const id of ent.fiches) {
    const f = await chargerFiche(id);
    if (!f) continue;
    const resume = resumePiece(f.saisie, unite);
    const n = (vus.get(resume.titre) ?? 0) + 1;
    vus.set(resume.titre, n);
    if (n > 1) resume.titre = `${resume.titre} (${n})`;
    pieces.push(resume);
    // Aucun mur mesuré : la pièce figure au résumé, SANS page de plan (jamais un plan tout en « ? »).
    if (!resume.planPossible) continue;

    const variantes = await chargerVariantes(id);
    if (!variantes.length) {
      const plan = calculerPlan(f.saisie);
      plans.push({
        cle: `${id}:piece`,
        titre: `${resume.titre} — pièce existante`,
        details: ["Plan de la pièce telle que mesurée."],
        png: await imagePlan(() => rendrePlanCalculeSvg(plan, { unite })),
        scene: construireScene3d(f.saisie, plan, unite),
        finis: FINIS_DEFAUT,
      });
      continue;
    }
    for (const v of variantes) {
      const vue = vueVariante(f.saisie, v);
      const plan = calculerPlan(vue.saisie);
      const finis = finisDe(v);
      const details = [
        v.partirDeZero ? "Partir de zéro : l'aménagement existant est retiré." : null,
        liste("Murs retirés", f.saisie.murs.flatMap((m, i) => (vue.mursRetires.has(m.ref) ? [`mur ${i + 1}`] : []))),
        liste("Éléments proposés", vue.saisie.elements.filter((e) => vue.proposes.has(e.ref)).map((e) => (e.largeur.mm !== null ? `${nomElement(e)} (${mmEnTexte(e.largeur.mm, unite)})` : nomElement(e)))),
        liste("Éléments existants retirés", f.saisie.elements.filter((e) => vue.masques.get(e.ref) === "retire").map(nomElement)),
        `Finis — ${(Object.keys(FINIS) as CategorieFini[]).map((c) => `${LIBELLE_CATEGORIE_FINI[c].toLowerCase()} : ${(FINIS[c] as readonly Fini[]).find((x) => x.cle === finis[c])?.libelle ?? finis[c]}`).join(" · ")}.`,
        v.notes?.trim() ? `Note : ${v.notes.trim().replace(/\s+/g, " ").slice(0, 160)}` : null,
      ].filter((x): x is string => !!x).slice(0, MAX_DETAILS);
      plans.push({
        cle: `${id}:${v.id}`,
        titre: `${resume.titre} — ${v.nom}`,
        details,
        png: await imagePlan(() => rendrePlanCalculeSvg(plan, { unite, mursRetires: vue.mursRetires, elementsProposes: vue.proposes })),
        scene: construireScene3d(vue.saisie, plan, unite, { mursRetires: vue.mursRetires, elementsProposes: vue.proposes }),
        finis,
      });
    }
  }

  const nomsPieces = [...new Set(pieces.map((p) => p.titre.replace(/ \(\d+\)$/, "")))];
  return {
    client: { nom: ent.nom, adresse: ent.adresse },
    projet: ent.projet ?? (nomsPieces.length ? `Rénovation — ${nomsPieces.join(", ")}` : "Rénovation"),
    date: new Intl.DateTimeFormat("fr-CA", { dateStyle: "long", timeZone: "America/Toronto" }).format(new Date()),
    pieces,
    plans,
  };
}
