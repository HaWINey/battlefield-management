/**
 * Job INFOLETTRE_PREPARER (dimanche 18 h, heure de Québec) :
 *   1. choisit le projet, la recette et la mise en page (anti-répétition);
 *   2. l'IA rédige les textes des 3 éditions (clients, référencement, sous-traitants);
 *   3. contrôles automatiques : un problème → nouvel essai de l'IA, puis numéro BLOQUÉ;
 *   4. courriel d'aperçu + texto à l'admin avec le lien « Bloquer »;
 *   5. planifie l'envoi (mardi 9 h) et la préparation de la semaine suivante.
 * L'envoi part SANS approbation (décision de l'admin, 2026-11-08), sauf blocage.
 */
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { getLlm, extractJson, type LlmProvider } from "@/lib/llm";
import { sendEmail } from "@/lib/gmail";
import { texterAdminSeulement } from "@/lib/notify-admin";
import { echapper } from "@/lib/partenaires/gabarits";
import { controler } from "@/lib/infolettre/controles";
import { rendreEdition, MISES_EN_PAGE, type ContenuInfolettre, type Edition } from "@/lib/infolettre/gabarit";
import { lienApercu, lienBloquer } from "@/lib/infolettre/liens";
import { chantiersAVenir, historique, nomsClients, projetsDisponibles, recettesDisponibles, type ProjetSource, type RecetteSource } from "@/lib/infolettre/sources";
import { dateLongue, moisQuebec, prochainEnvoi, prochainePreparation } from "@/lib/infolettre/temps";
import type { Identite } from "@/lib/organisation/identite";
import { getIdentite } from "@/lib/organisation/parametres";
import { consigneTon } from "@/lib/marque/marque";

/**
 * Adresse du pied de l'infolettre : L'admin ne veut PAS y afficher son adresse (2026-11-08).
 * Variable séparée de ADRESSE_POSTALE_OPERATRICE (suivis partenaires) ; vide = pas d'adresse affichée.
 * À remplir avec une case postale si l'admin en obtient une.
 */
export const adressePostale = () => process.env.INFOLETTRE_ADRESSE?.trim() || "";

const Sortie = z.object({
  clients: z.object({ sujet: z.string(), preheader: z.string(), intro: z.string() }),
  partenaires: z.object({ sujet: z.string(), preheader: z.string(), introReferencement: z.string(), introSousTraitants: z.string() }),
  projet: z.object({ titre: z.string(), texte: z.string() }),
  conseil: z.object({ sujet: z.string(), titre: z.string(), points: z.array(z.object({ titre: z.string(), texte: z.string() })) }),
  recette: z.object({ texte: z.string() }),
  referencement: z.object({ titre: z.string(), texte: z.string(), avantage: z.string() }),
  sousTraitants: z.object({ titre: z.string(), texte: z.string() }),
  nouvelle: z.object({ titre: z.string(), texte: z.string() }),
});
type SortieIa = z.infer<typeof Sortie>;

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

export function promptSysteme(identite: Identite): string {
  return `Tu rédiges l'infolettre hebdomadaire de ${identite.signature.toLocaleUpperCase("fr-CA")} (${identite.nom}), entrepreneur en rénovation de cuisines et de salles de bain, terrassement et pavé, dans la région de Québec. Ton : chaleureux, simple, québécois sans joual, vouvoiement. Phrases courtes.

Règles ABSOLUES (un contrôle automatique bloque le numéro sinon) :
- JAMAIS de prix, montant, chiffre d'argent, pourcentage, ni les mots prix, coût, tarif, rabais, gratuit, promo.
- JAMAIS de tiret long (— ou –). Utilise des virgules, deux-points ou des phrases courtes.
- N'invente AUCUN fait : pas de nom de client, de ville, de durée, de matériau, de nouvel employé, de prix gagné ou de chiffre qui ne sont pas dans les informations fournies. Reste général quand tu ne sais pas.
- On dit « Québec », jamais « Montréal ».
- Les intros viennent juste après « Bonjour Julie, » (ou « Bonjour, ») : elles commencent par une majuscule. 1 ou 2 phrases.
- Sujets : 60 caractères max, concrets, sans emoji, sans majuscules partout. Preheader : 90 caractères max.
- Gras permis avec **mot**, rien d'autre comme mise en forme.

Les éditions :
1. CLIENTS (anciens clients) : projet de la semaine, conseil de saison (2 à 4 points courts, utiles, liés au mois), recette (1 phrase d'invitation).
2. PARTENAIRES DE RÉFÉRENCEMENT (courtiers, designers, inspecteurs…) : ce qu'eux et leurs clients y gagnent d'abord. Avantages réels à utiliser : leurs clients sont entre bonnes mains et satisfaits, zéro travail pour eux (on rappelle le client dans les 2 jours ouvrables et on les tient au courant), une commission (SANS JAMAIS de chiffre), la soirée de réseautage annuelle de ${identite.signature.toLocaleUpperCase("fr-CA")}. But : qu'ils pensent à nous et réfèrent.
3. SOUS-TRAITANTS : les types de chantiers qui s'en viennent, on aime travailler avec des spécialistes fiables, écrivez-nous vos disponibilités.
Le bloc « nouvelle » (partenaires) parle de la saison chez ${identite.signature.toLocaleUpperCase("fr-CA")} (planification, type de travaux du moment) sans inventer de fait.

Réponds UNIQUEMENT en JSON :
{"clients":{"sujet":"","preheader":"","intro":""},"partenaires":{"sujet":"","preheader":"","introReferencement":"","introSousTraitants":""},"projet":{"titre":"","texte":""},"conseil":{"sujet":"3 à 6 mots qui résument le thème","titre":"","points":[{"titre":"","texte":""}]},"recette":{"texte":""},"referencement":{"titre":"","texte":"","avantage":""},"sousTraitants":{"titre":"","texte":""},"nouvelle":{"titre":"","texte":""}}`;
}

function promptUtilisateur(o: { maintenant: Date; numero: number; projet: ProjetSource; recette: RecetteSource; sujetsDeja: string[]; chantiers: string[]; problemes?: string[] }): string {
  return [
    `Infolettre nº ${o.numero}, envoyée en ${MOIS[moisQuebec(o.maintenant)]}.`,
    `Projet de la semaine (seule information disponible, n'ajoute rien) : ${o.projet.indice}. ${o.projet.avant ? "Photos avant et après." : "Une photo du résultat."}`,
    `Recette de la semaine : ${o.recette.titre}.`,
    `Thèmes de conseil DÉJÀ traités (choisis-en un autre) : ${o.sujetsDeja.length ? o.sujetsDeja.join(" ; ") : "aucun"}.`,
    `Chantiers à venir (pour les sous-traitants) : ${o.chantiers.length ? o.chantiers.join(", ") : "rénovations de cuisines et de salles de bain, terrassement au printemps"}.`,
    o.problemes?.length ? `\nTA VERSION PRÉCÉDENTE A ÉTÉ REFUSÉE par le contrôle automatique pour ces raisons, corrige-les :\n- ${o.problemes.join("\n- ")}` : "",
  ].join("\n");
}

async function rediger(llm: LlmProvider, user: string): Promise<SortieIa | null> {
  const identiteOrg = await getIdentite();
  const systeme = promptSysteme(identiteOrg) + consigneTon(identiteOrg.marque);
  for (let i = 0; i < 3; i++) {
    try {
      const brut = await llm.complete({ outil: "infolettre", system: systeme, messages: [{ role: "user", content: user }], json: true, temperature: 0.8, maxTokens: 2500 });
      const r = Sortie.safeParse(extractJson(brut));
      if (r.success) return r.data;
      journal.error("[infolettre] sortie IA invalide:", r.error.message.slice(0, 300));
    } catch (e) {
      journal.error(`[infolettre] appel IA ${i + 1}/3:`, (e as Error).message);
    }
  }
  return null;
}

/** Premier élément pas encore paru récemment (ordre de la liste = priorité). */
function choisir<T>(liste: T[], cle: (x: T) => string, deja: string[]): T | null {
  return liste.find((x) => !deja.includes(cle(x))) ?? liste[0] ?? null;
}

function assembler(numero: number, envoiAt: Date, numMise: number, s: SortieIa, projet: ProjetSource, recette: RecetteSource): ContenuInfolettre {
  return {
    numero,
    envoiAt: envoiAt.toISOString(),
    dateTexte: dateLongue(envoiAt),
    mise: MISES_EN_PAGE[numMise % MISES_EN_PAGE.length],
    clients: s.clients,
    partenaires: s.partenaires,
    projet: { cle: projet.cle, titre: s.projet.titre, texte: s.projet.texte, avant: projet.avant, apres: projet.apres, lien: projet.lien },
    conseil: s.conseil,
    recette: { slug: recette.slug, titre: recette.titre, texte: s.recette.texte, url: recette.url, image: recette.image },
    referencement: s.referencement,
    sousTraitants: s.sousTraitants,
    nouvelle: s.nouvelle,
  };
}

async function planifier(type: string, runAt: Date, payload: Record<string, unknown>) {
  await (await prismaOrg()).db.scheduledJob.create({ data: { organizationId: await getOrgId(), type, runAt, status: "PENDING", payload: payload as Prisma.InputJsonValue } });
}

/** Garantit qu'une préparation future est planifiée (la chaîne ne doit jamais casser). */
export async function garantirPreparation(maintenant = new Date()): Promise<Date> {
  const deja = await (await prismaOrg()).db.scheduledJob.findFirst({ where: { type: "INFOLETTRE_PREPARER", status: { in: ["PENDING", "RUNNING"] }, runAt: { gt: maintenant } } });
  if (deja) return deja.runAt;
  const runAt = prochainePreparation(maintenant);
  await planifier("INFOLETTRE_PREPARER", runAt, {});
  return runAt;
}

export async function preparerInfolettre(opts: { maintenant?: Date; llm?: LlmProvider; force?: boolean } = {}): Promise<string> {
  const maintenant = opts.maintenant ?? new Date();
  try {
    return await preparer(maintenant, opts.llm ?? getLlm(), opts.force ?? false);
  } finally {
    // Semaine suivante : planifiée même si celle-ci a échoué.
    await garantirPreparation(new Date(maintenant.getTime() + 3600_000)).catch((e) => journal.error("[infolettre] planif:", (e as Error).message));
  }
}

/** Rédige et contrôle un numéro SANS rien écrire ni envoyer (aussi utilisé pour les répétitions). */
export async function composer(maintenant: Date, llm: LlmProvider, envoiAt = prochainEnvoi(maintenant)): Promise<{ numero: number; contenu: ContenuInfolettre | null; problemes: string[] }> {
  const [projets, recettes, chantiers, noms] = await Promise.all([projetsDisponibles(), recettesDisponibles(), chantiersAVenir(), nomsClients()]);
  const h = await historique(projets.length, recettes.length);
  const dernier = await (await prismaOrg()).db.infolettre.aggregate({ _max: { numero: true } });
  const numero = (dernier._max.numero ?? 0) + 1;
  const projet = choisir(projets, (p) => p.cle, h.projets);
  const recette = choisir(recettes, (r) => r.slug, h.recettes);

  let contenu: ContenuInfolettre | null = null;
  let problemes: string[] = [];
  if (!projet || !recette) {
    problemes = [!projet ? "aucun projet disponible" : "", !recette ? `aucune recette lisible sur ${(await getIdentite()).site ?? "le site"}` : ""].filter(Boolean);
  } else {
    for (let essai = 0; essai < 2; essai++) {
      const s = await rediger(llm, promptUtilisateur({ maintenant, numero, projet, recette, sujetsDeja: h.sujetsConseil, chantiers, problemes: essai ? problemes : undefined }));
      if (!s) {
        problemes = ["l'IA n'a pas produit de texte lisible"];
        continue;
      }
      contenu = assembler(numero, envoiAt, numero - 1, s, projet, recette);
      problemes = controler(contenu, h, { nomsInterdits: noms });
      if (!problemes.length) break;
    }
    // Images et liens joignables (un 404 = trou dans le courriel).
    if (contenu) problemes.push(...(await liensCasses(contenu)));
  }
  return { numero, contenu, problemes };
}

async function preparer(maintenant: Date, llm: LlmProvider, force: boolean): Promise<string> {
  // En pause (CRM ou INFOLETTRE_ACTIVE=false) : rien n'est préparé, sauf « Préparer maintenant ».
  const { infolettreActive } = await import("@/lib/infolettre/etat");
  if (!force && !(await infolettreActive())) return "saute";
  const envoiAt = prochainEnvoi(maintenant);
  if (await (await prismaOrg()).db.infolettre.findFirst({ where: { envoiAt } })) return "saute"; // déjà préparée
  const { numero, contenu, problemes } = await composer(maintenant, llm, envoiAt);
  const adresse = adressePostale();

  const statut = problemes.length ? "BLOQUEE" : "PRETE";
  const inf = await (await prismaOrg()).db.infolettre.create({
    data: {
      organizationId: await getOrgId(),
      numero,
      envoiAt,
      statut,
      contenu: (contenu ?? { numero, envoiAt: envoiAt.toISOString() }) as unknown as Prisma.InputJsonValue,
      problemes,
      raisonBlocage: problemes.length ? "contrôles automatiques" : null,
      bloqueeAt: problemes.length ? maintenant : null,
    },
  });
  if (statut === "PRETE") await planifier("INFOLETTRE_ENVOYER", envoiAt, { infolettreId: inf.id });
  await avertirAdmin(inf.id, numero, envoiAt, problemes, contenu, adresse).catch((e) => journal.error("[infolettre] aperçu l'admin:", (e as Error).message));
  return statut === "PRETE" ? "prete" : "bloquee";
}

async function liensCasses(c: ContenuInfolettre): Promise<string[]> {
  const urls = [c.projet.apres, c.projet.avant, c.recette.image, c.recette.url].filter((u): u is string => !!u);
  const res = await Promise.all(
    urls.map(async (u) => {
      try {
        const r = await fetch(u, { method: "GET", signal: AbortSignal.timeout(15000) });
        return r.ok ? null : `lien ou image inaccessible (HTTP ${r.status}) : ${u.slice(0, 120)}`;
      } catch (e) {
        return `lien ou image inaccessible (${(e as Error).message.slice(0, 60)}) : ${u.slice(0, 120)}`;
      }
    }),
  );
  return res.filter((x): x is string => !!x);
}

const NOMS_EDITIONS: Record<Edition, string> = { clients: "Clients", referencement: "Partenaires · référencement", soustraitants: "Partenaires · sous-traitants" };

async function avertirAdmin(id: string, numero: number, envoiAt: Date, problemes: string[], c: ContenuInfolettre | null, adresse: string) {
  const quand = `${dateLongue(envoiAt)} à 9 h`;
  if (problemes.length) {
    await texterAdminSeulement(`📰 Infolettre nº ${numero} BLOQUÉE (rien ne partira) : ${problemes.slice(0, 3).join(" ; ")}${problemes.length > 3 ? "…" : ""}`);
  } else {
    await texterAdminSeulement(`📰 Infolettre nº ${numero} prête : elle part le ${quand}. Aperçu dans tes courriels. Pour la bloquer : ${lienBloquer(id)}`);
  }
  const liens = (["clients", "referencement", "soustraitants"] as Edition[])
    .map((e) => `<a href="${lienApercu(id, e)}" style="color:#b23a58">${NOMS_EDITIONS[e]}</a>`)
    .join(" · ");
  const resume =
    `<div style="font:14px/1.6 Arial,sans-serif;color:#1a1718;max-width:600px;margin:0 auto 16px;padding:16px 20px;background:#f8edf0;border-radius:4px">` +
    (problemes.length
      ? `<p style="margin:0 0 8px"><strong>Infolettre nº ${numero} BLOQUÉE</strong> : rien ne partira.</p><ul>${problemes.map((p) => `<li>${echapper(p)}</li>`).join("")}</ul>`
      : `<p style="margin:0 0 8px"><strong>Infolettre nº ${numero}</strong> : envoi automatique le ${quand}.</p>` +
        `<p style="margin:0 0 12px"><a href="${lienBloquer(id)}" style="display:inline-block;padding:10px 18px;background:#b23a58;color:#fff;text-decoration:none;border-radius:3px;font-weight:bold">Bloquer l'envoi</a></p>`) +
    (c ? `<p style="margin:0">Voir chaque édition : ${liens}</p>` : "") +
    `</div>`;
  const apercu = c ? rendreEdition(await getIdentite(), c, "clients", adresse).replaceAll("{salut}", "Bonjour l'admin,").replaceAll("{lien_desabonnement}", "#").replaceAll("{lien_cta}", "#") : "";
  if (process.env.NOTIFY_ADMIN_EMAIL) await sendEmail({
    to: process.env.NOTIFY_ADMIN_EMAIL,
    subject: `${problemes.length ? "⛔ BLOQUÉE" : "📰 Aperçu"} · infolettre nº ${numero}${c ? ` : ${c.clients.sujet}` : ""}`,
    html: apercu ? apercu.replace(/<body([^>]*)>/, `<body$1>${resume}`) : resume,
    envoi: { categorie: "INTERNE", automatique: true, source: "aperçu de l'infolettre à l'admin" },
  });
}
