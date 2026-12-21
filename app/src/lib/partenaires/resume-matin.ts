/**
 * Résumé du matin (courriel à l'admin, une fois par jour après 8 h, heure de Québec) :
 * clients référés, appels planifiés, qui reprendre, ententes à envoyer, ce que l'IA des
 * partenaires a répondu (agent.ts), réponses reçues, messages envoyés, problèmes, ce qui part
 * aujourd'hui. Une seule liste par jour au lieu d'une alerte par réponse; chaque liste est
 * bornée (MAX_LISTE) pour rester lisible même avec des milliers de réponses.
 * Appelé par /api/worker/jobs (aux 2 min) ; AppSetting « resume-matin:AAAA-MM-JJ »
 * empêche le doublon. Rien à dire → pas de courriel.
 */

import { prismaOrg } from "@/lib/organisation/db";
import { reglagesDe, reglagesPlateforme } from "@/lib/reglages";
import { sendEmail } from "@/lib/gmail";
import { echapper } from "@/lib/partenaires/gabarits";
import { urlApp } from "@/lib/config/url-app";

const FUSEAU = "America/Toronto";
const HEURE_RESUME = 8;
/** Éléments affichés au plus par liste dans le courriel (le reste : « … et N autres »). */
export const MAX_LISTE = 30;

/** Actions journalisées par l'IA des partenaires (voir agent.ts). */
export const ACTIONS_IA = ["CLIENT_REFERE", "CONFIRMER_RDV", "HUMAIN", "ENTENTE", "PROPOSER_RDV", "REPONDRE", "PAS_INTERESSE", "FIN"] as const;

/** Une action de l'IA des partenaires (ligne AuditLog « IA partenaire — … »). */
export interface EchangeIa {
  qui: string;
  /** Type de partenaire (Courtier immobilier, Designer…). */
  type?: string;
  action: string;
  resume: string;
  /** Extrait du message reçu. */
  recu: string;
  /** Extrait de ce que l'IA a envoyé. */
  envoye: string;
  /** Précision du journal : « appel planifié jeudi 6 novembre 10 h 00 », « client référé : … », raison du HUMAIN. */
  detail: string;
  quand: Date;
}

export interface ResumeIa {
  /** Nombre d'actions par type (HUMAIN : une par passage de main). */
  parAction: Record<string, number>;
  clientsReferes: EchangeIa[];
  rdvPlanifies: EchangeIa[];
  /** HUMAIN : l'IA a passé la main à l'admin. */
  aReprendre: EchangeIa[];
  ententesAEnvoyer: EchangeIa[];
  /** Les autres actions (REPONDRE, PROPOSER_RDV, PAS_INTERESSE…). */
  conversations: EchangeIa[];
}

export const iaVide = (): ResumeIa => ({ parAction: {}, clientsReferes: [], rdvPlanifies: [], aReprendre: [], ententesAEnvoyer: [], conversations: [] });

/** Ententes de référencement (entente.ts, journal « Entente — … ») des dernières 24 h. */
export interface ResumeEntentes {
  /** Signées depuis hier (« signée par … »). */
  signees: { qui: string; detail: string; quand: Date }[];
  /** Envoyées ou renvoyées depuis hier. */
  envoyees: number;
  /** ENVOYEE depuis plus de 3 jours, toujours pas signées. */
  enAttente: number;
}

export const ententesVide = (): ResumeEntentes => ({ signees: [], envoyees: 0, enAttente: 0 });

export interface DonneesResume {
  aRappeler: { titre: string; depuis: Date }[];
  reponses: { qui: string; canal: string; extrait: string; quand: Date }[];
  /** Nombre total de réponses reçues (la liste `reponses` peut être tronquée). */
  reponsesTotal?: number;
  ia: ResumeIa;
  /** Absent = rien (anciens appels / tests). */
  ententes?: ResumeEntentes;
  envoyes: { courriels: number; textos: number };
  problemes: string[];
  textosImpossibles: number;
  desabonnes: number;
  aujourdHui: number;
}

const heure = (d: Date) => new Intl.DateTimeFormat("fr-CA", { timeZone: FUSEAU, weekday: "short", hour: "2-digit", minute: "2-digit" }).format(d);

const nbIa = (ia: ResumeIa) => ia.clientsReferes.length + ia.rdvPlanifies.length + ia.aReprendre.length + ia.ententesAEnvoyer.length + ia.conversations.length;

export function resumeVide(d: DonneesResume): boolean {
  const ent = d.ententes ?? ententesVide();
  return (
    ent.signees.length === 0 && ent.envoyees === 0 && ent.enAttente === 0 &&
    d.aRappeler.length === 0 && d.reponses.length === 0 && !d.reponsesTotal && d.envoyes.courriels + d.envoyes.textos === 0 &&
    d.problemes.length === 0 && d.textosImpossibles === 0 && d.desabonnes === 0 && d.aujourdHui === 0 &&
    nbIa(d.ia) === 0 && Object.values(d.ia.parAction).every((v) => !v)
  );
}

const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;

const LIBELLES_ACTION: Record<string, [string, string]> = {
  REPONDRE: ["réponse simple", "réponses simples"],
  PROPOSER_RDV: ["appel proposé", "appels proposés"],
  CONFIRMER_RDV: ["appel planifié", "appels planifiés"],
  CLIENT_REFERE: ["client référé", "clients référés"],
  ENTENTE: ["entente promise", "ententes promises"],
  PAS_INTERESSE: ["pas intéressé", "pas intéressés"],
  HUMAIN: ["passage de main", "passages de main"],
  FIN: ["fin de conversation", "fins de conversation"],
};

/** Titre de la tâche créée par agent.ts quand l'IA passe la main (pour ne pas lister deux fois). */
const titreTacheHumain = (e: EchangeIa) => `🤝 ${e.qui} : à reprendre (${e.detail})`;

/** Courriel du résumé (code pur, testé). */
export function courrielResume(d: DonneesResume, lienCrm: string): { sujet: string; html: string } {
  const ia = d.ia;
  const ent = d.ententes ?? ententesVide();
  // Les passages de main déjà présents comme tâche « 🤝 » ouverte ne sont listés qu'une fois.
  const titresTaches = new Set(d.aRappeler.map((t) => t.titre));
  const humains = ia.aReprendre.filter((e) => !titresTaches.has(titreTacheHumain(e)));
  const n = d.aRappeler.length + humains.length;

  const morceaux = [
    ia.clientsReferes.length ? `🌟 ${pluriel(ia.clientsReferes.length, "client référé", "clients référés")}` : "",
    ent.signees.length ? `✍️ ${pluriel(ent.signees.length, "entente signée", "ententes signées")}` : "",
    ia.rdvPlanifies.length ? `📞 ${pluriel(ia.rdvPlanifies.length, "appel planifié", "appels planifiés")}` : "",
    n ? `☎️ ${n} à reprendre` : "",
    ia.ententesAEnvoyer.length ? `📄 ${pluriel(ia.ententesAEnvoyer.length, "entente à envoyer", "ententes à envoyer")}` : "",
  ].filter(Boolean);
  if (!morceaux.length && ia.conversations.length) morceaux.push(`💬 ${pluriel(ia.conversations.length, "échange de l'IA", "échanges de l'IA")}`);
  const sujet =
    (morceaux.length ? morceaux.join(" · ") : "Résumé du matin") +
    (d.problemes.length ? ` · ⚠️ ${d.problemes.length} problème${d.problemes.length > 1 ? "s" : ""}` : "") +
    " — CRM Exemple";

  const gris = (t: string) => `<span style="color:#6b6466">${t}</span>`;
  const titre = (t: string) => `<h2 style="margin:24px 0 8px;font-size:16px;color:#b23a58">${t}</h2>`;
  const liste = (items: string[]) => `<ul style="margin:0;padding-left:20px">${items.map((i) => `<li style="margin:4px 0">${i}</li>`).join("")}</ul>`;
  /** Liste bornée à MAX_LISTE éléments ; `total` = vrai nombre (si la liste reçue est déjà tronquée). */
  const listeBornee = (items: string[], total = items.length) => {
    const reste = Math.max(0, total - Math.min(items.length, MAX_LISTE));
    return liste(items.slice(0, MAX_LISTE)) + (reste ? `<p style="margin:4px 0 0;color:#6b6466">… et ${reste} autre${reste > 1 ? "s" : ""} : voir <a href="${echapper(lienCrm)}/referencement" style="color:#b23a58">Référencement</a></p>` : "");
  };
  const qui = (e: EchangeIa) => `<strong>${echapper(e.qui)}</strong>${e.type ? ` ${gris(`· ${echapper(e.type)}`)}` : ""}`;
  const citation = (t: string) => (t ? `« ${echapper(t)} »` : "");
  const parties: string[] = [];

  if (ia.clientsReferes.length) {
    parties.push(titre(`🌟 Clients référés (${ia.clientsReferes.length})`));
    parties.push(listeBornee(ia.clientsReferes.map((e) => `${qui(e)} : ${echapper(e.detail || e.resume)} ${gris(`· ${heure(e.quand)}`)}<br/>${gris("À appeler d'ici 2 jours ouvrables (lead créé).")}`)));
  }

  if (ent.signees.length) {
    parties.push(titre(`✍️ Ententes signées (${ent.signees.length})`));
    parties.push(listeBornee(ent.signees.map((e) => `<strong>${echapper(e.qui)}</strong>${e.detail ? ` : ${echapper(e.detail)}` : ""} ${gris(`· ${heure(e.quand)}`)}<br/>${gris("Partenaire passé Actif, copie signée envoyée.")}`)));
  }

  if (ia.rdvPlanifies.length) {
    parties.push(titre(`📞 Appels planifiés (${ia.rdvPlanifies.length})`));
    parties.push(listeBornee(ia.rdvPlanifies.map((e) => `${qui(e)} : ${echapper(e.detail || "appel planifié")}${e.resume ? ` ${gris(`· ${echapper(e.resume)}`)}` : ""}`)));
  }

  parties.push(titre(`☎️ À reprendre toi-même (${n})`));
  parties.push(
    n
      ? listeBornee([
          ...d.aRappeler.map((t) => `${echapper(t.titre)} ${gris(`· depuis ${heure(t.depuis)}`)}`),
          ...humains.map((e) => `${qui(e)} : ${echapper(e.detail || "l'IA passe la main")} ${gris(`· ${heure(e.quand)}`)}${e.recu ? `<br/>${gris(citation(e.recu))}` : ""}`),
        ])
      : `<p style="margin:0;color:#6b6466">Personne pour l'instant.</p>`,
  );

  if (ia.ententesAEnvoyer.length) {
    parties.push(titre(`📄 Ententes à envoyer (${ia.ententesAEnvoyer.length})`));
    parties.push(listeBornee(ia.ententesAEnvoyer.map((e) => `${qui(e)} ${gris(`· promise ${heure(e.quand)}, d'ici 1 jour ouvrable`)}`)));
  }

  const comptes = ACTIONS_IA.filter((a) => ia.parAction[a]).map((a) => {
    const [un, plusieurs] = LIBELLES_ACTION[a] ?? [a, a];
    return pluriel(ia.parAction[a], un, plusieurs);
  });
  if (comptes.length || ia.conversations.length) {
    const total = Object.values(ia.parAction).reduce((s, v) => s + v, 0);
    parties.push(titre(`💬 Conversations de l'IA (${total || ia.conversations.length})`));
    if (comptes.length) parties.push(`<p style="margin:0 0 6px">${comptes.join(" · ")}</p>`);
    if (ia.conversations.length) {
      parties.push(
        listeBornee(
          ia.conversations.map(
            (e) => `${qui(e)} ${gris(`(${echapper((LIBELLES_ACTION[e.action]?.[0] ?? e.action))}, ${heure(e.quand)})`)}<br/>${citation(e.recu)} → ${citation(e.envoye) || gris("(rien)")}`,
          ),
        ),
      );
    }
  }

  if (d.reponses.length) {
    const total = Math.max(d.reponsesTotal ?? 0, d.reponses.length);
    parties.push(titre(`📨 Réponses reçues depuis hier (${total})`));
    parties.push(listeBornee(d.reponses.map((r) => `<strong>${echapper(r.qui)}</strong> (${r.canal === "SMS" ? "texto" : "courriel"}, ${heure(r.quand)}) : « ${echapper(r.extrait)} »`), total));
  }

  parties.push(titre("📤 Suivi automatique"));
  parties.push(
    liste([
      `Envoyés depuis hier : ${d.envoyes.courriels} courriel(s), ${d.envoyes.textos} texto(s)`,
      `Prévus d'ici demain matin : ${d.aujourdHui} message(s)`,
      ...(ent.envoyees || ent.enAttente
        ? [
            [
              ent.envoyees ? `Ententes envoyées depuis hier : ${ent.envoyees}` : "",
              ent.enAttente ? `${pluriel(ent.enAttente, "entente envoyée il y a plus de 3 jours, toujours pas signée", "ententes envoyées il y a plus de 3 jours, toujours pas signées")}` : "",
            ].filter(Boolean).join(" · "),
          ]
        : []),
      ...(d.desabonnes ? [`Désabonnés : ${d.desabonnes}`] : []),
      ...(d.textosImpossibles ? [`Textos impossibles (ligne fixe ou numéro invalide, courriel parti quand même) : ${d.textosImpossibles}`] : []),
    ]),
  );

  if (d.problemes.length) {
    parties.push(titre(`⚠️ Problèmes (${d.problemes.length})`));
    parties.push(liste(d.problemes.map(echapper)));
  }

  const html =
    `<div style="font-family:Montserrat,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.55;color:#1a1718;max-width:600px">` +
    `<div style="height:5px;background:#d04c6c;border-radius:4px"></div>` +
    parties.join("") +
    `<p style="margin:28px 0 0"><a href="${echapper(lienCrm)}/referencement" style="color:#b23a58">Ouvrir Référencement</a> · <a href="${echapper(lienCrm)}/" style="color:#b23a58">Tâches du CRM</a></p>` +
    `</div>`;
  return { sujet, html };
}

function partiesQuebec(d: Date): { jour: string; heure: number } {
  const jour = new Intl.DateTimeFormat("en-CA", { timeZone: FUSEAU, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: FUSEAU, hour: "numeric", hourCycle: "h23" }).format(d));
  return { jour, heure: h };
}

export async function collecterResume(maintenant = new Date()): Promise<DonneesResume> {
  const depuis = new Date(maintenant.getTime() - 24 * 3600_000);

  const todos = await (await prismaOrg()).db.todo.findMany({
    // « 🤝 Reprise humaine — … » = passages de main du lead engine (leads clients), pas des partenaires.
    // Échéance lointaine (ex. « recontacter au retour de congé » dans un an) : pas à reprendre ce matin.
    where: {
      statut: "A_FAIRE",
      titre: { startsWith: "🤝" },
      NOT: { titre: { startsWith: "🤝 Reprise humaine" } },
      OR: [{ echeance: null }, { echeance: { lte: new Date(maintenant.getTime() + 7 * 86_400_000) } }],
    },
    orderBy: { createdAt: "asc" },
    select: { titre: true, createdAt: true },
    take: 50,
  });
  // « Ça m'intéresse » cliqué, pas encore rappelé (relance due).
  const interesses = await (await prismaOrg()).db.referrer.findMany({
    // Pas ceux dont l'appel prévu est passé (le texto « ✅ Envoyer l'entente » d'après-appel s'en occupe)
    // ni ceux qui ont déjà l'entente : sinon ils restaient « à reprendre » tous les matins.
    where: {
      statut: "INTERESSE",
      rappelContactAt: { lte: maintenant },
      OR: [{ appelPrevuAt: null }, { appelPrevuAt: { gt: maintenant } }],
      ententes: { none: { statut: { in: ["ENVOYEE", "SIGNEE"] } } },
    },
    select: { nom: true, agence: true, phone: true, interesseAt: true, rappelContactAt: true },
    take: 50,
  });
  const aRappeler = [
    ...todos.map((t) => ({ titre: t.titre, depuis: t.createdAt })),
    ...interesses.map((r) => ({
      titre: `⭐ ${r.nom}${r.agence ? ` (${r.agence})` : ""} a cliqué « Ça m'intéresse »${r.phone ? ` — ${r.phone}` : ""}`,
      depuis: r.interesseAt ?? r.rappelContactAt ?? maintenant,
    })),
  ];

  const entrants = await (await prismaOrg()).db.referrerMessage.findMany({
    where: { sens: "ENTRANT", createdAt: { gte: depuis } },
    orderBy: { createdAt: "asc" },
    include: { referrer: { select: { nom: true, agence: true } } },
    take: MAX_LISTE,
  });
  const reponsesTotal = await (await prismaOrg()).db.referrerMessage.count({ where: { sens: "ENTRANT", createdAt: { gte: depuis } } });
  const sortants = await (await prismaOrg()).db.referrerMessage.groupBy({ by: ["canal"], where: { sens: "SORTANT", createdAt: { gte: depuis } }, _count: { _all: true } });
  const nb = (c: string) => sortants.find((s) => s.canal === c)?._count._all ?? 0;

  // Import dynamique : agent.ts tire l'IA, l'agenda, les textos… (inutile pour les tests du code pur).
  const { PREFIXE_JOURNAL } = await import("@/lib/partenaires/agent");
  const ia = await collecterIa(depuis, PREFIXE_JOURNAL);

  const { PREFIXE_JOURNAL_ENTENTE } = await import("@/lib/partenaires/entente");
  const ententes = await collecterEntentes(depuis, maintenant, PREFIXE_JOURNAL_ENTENTE);

  // Le journal de l'IA (« IA partenaire — … ») et celui des ententes (« Entente — … ») ne sont
  // jamais des problèmes : ils ont leur propre section.
  const journal = await (await prismaOrg()).db.auditLog.findMany({
    where: {
      entityType: "REFERENCEMENT",
      createdAt: { gte: depuis },
      NOT: [{ summary: { startsWith: PREFIXE_JOURNAL } }, { userName: "IA partenaires" }, { summary: { startsWith: PREFIXE_JOURNAL_ENTENTE } }, { userName: "Ententes" }],
      OR: [{ summary: { contains: "abandonné" } }, { summary: { contains: "non envoyé" } }, { summary: { startsWith: "Désabonnement" } }],
    },
    select: { summary: true, changes: true },
  });
  const { numeroNonTextable } = await import("@/lib/actions/partenaire-followup");
  let textosImpossibles = 0;
  let desabonnes = 0;
  const problemes: string[] = [];
  for (const j of journal) {
    if (j.summary.startsWith("Désabonnement")) desabonnes++;
    else if (j.summary.includes("texto") && numeroNonTextable(String((j.changes as { erreur?: string } | null)?.erreur ?? ""))) textosImpossibles++;
    else problemes.push(j.summary);
  }
  // Santé des tâches et intégrations : réglage de la PLATEFORME (lot 6).
  const sante = await reglagesPlateforme().parPrefixe("sante:");
  for (const s of sante) problemes.push(`${s.key.replace("sante:", "")} : ${s.value} échec(s) de suite en ce moment`);

  const aujourdHui = await (await prismaOrg()).db.scheduledJob.count({
    where: { type: "SUIVI_PARTENAIRE", status: "PENDING", runAt: { lte: new Date(maintenant.getTime() + 24 * 3600_000) } },
  });

  return {
    aRappeler,
    reponses: entrants.map((m) => ({
      qui: `${m.referrer.nom}${m.referrer.agence ? ` (${m.referrer.agence})` : ""}`,
      canal: m.canal,
      extrait: m.corps.replace(/\s+/g, " ").slice(0, 160),
      quand: m.createdAt,
    })),
    reponsesTotal,
    ia,
    ententes,
    envoyes: { courriels: nb("EMAIL"), textos: nb("SMS") },
    problemes: problemes.slice(0, 20),
    textosImpossibles,
    desabonnes,
    aujourdHui,
  };
}

/** Journal « Entente — … » des dernières 24 h + ententes en attente de signature depuis 3 jours. */
async function collecterEntentes(depuis: Date, maintenant: Date, prefixe: string): Promise<ResumeEntentes> {
  const lignes = await (await prismaOrg()).db.auditLog.findMany({
    where: { entityType: "REFERENCEMENT", createdAt: { gte: depuis }, summary: { startsWith: prefixe } },
    orderBy: { createdAt: "asc" },
    select: { entityId: true, summary: true, createdAt: true },
    take: 2000,
  });
  const res = ententesVide();
  const signees = lignes.filter((l) => l.summary.includes("signée par"));
  res.envoyees = lignes.filter((l) => l.summary.includes("envoyée à") || l.summary.includes("renvoyée à")).length;
  if (signees.length) {
    const ids = [...new Set(signees.map((l) => l.entityId))];
    const partenaires = await (await prismaOrg()).db.referrer.findMany({ where: { id: { in: ids } }, select: { id: true, nom: true, agence: true, type: true } });
    const parId = new Map(partenaires.map((p) => [p.id, p]));
    res.signees = signees.map((l) => {
      const p = parId.get(l.entityId);
      return {
        qui: p ? `${p.nom}${p.agence ? ` (${p.agence})` : ""}` : "Partenaire inconnu",
        detail: [p?.type, court(l.summary.slice(prefixe.length))].filter(Boolean).join(" · "),
        quand: l.createdAt,
      };
    });
  }
  res.enAttente = await (await prismaOrg()).db.ententePartenaire.count({ where: { statut: "ENVOYEE", envoyeeAt: { lt: new Date(maintenant.getTime() - 3 * 86_400_000) } } });
  return res;
}

const court = (t: unknown, n = 200) => (typeof t === "string" ? t.replace(/\s+/g, " ").trim().slice(0, n) : "");

/**
 * Sépare « ACTION (précision) — résumé » (summary écrit par agent.ts, préfixe retiré).
 * Code pur, exporté pour les tests.
 */
export function lireSummaryIa(summary: string, prefixe: string): { action: string | null; detail: string; reste: string } {
  const s = summary.startsWith(prefixe) ? summary.slice(prefixe.length).trim() : summary.trim();
  const humain = /^à reprendre par l'admin \((.*)\) — « (.*) »$/s.exec(s);
  if (humain) return { action: "HUMAIN", detail: humain[1], reste: humain[2] };
  const m = /^([A-Z_]+)(?: \((.*?)\))? — (.*)$/s.exec(s);
  if (m) return { action: m[1], detail: m[2] ?? "", reste: m[3] };
  return { action: null, detail: "", reste: s };
}

/** Journal de l'IA des partenaires des dernières 24 h, classé par action. */
async function collecterIa(depuis: Date, prefixe: string): Promise<ResumeIa> {
  const lignes = await (await prismaOrg()).db.auditLog.findMany({
    where: { entityType: "REFERENCEMENT", createdAt: { gte: depuis }, summary: { startsWith: prefixe } },
    orderBy: { createdAt: "asc" },
    select: { entityId: true, summary: true, changes: true, createdAt: true },
    take: 20_000, // garde-fou (l'IA plafonne à ~3000 réponses par jour)
  });
  const ia = iaVide();
  if (!lignes.length) return ia;

  const ids = [...new Set(lignes.map((l) => l.entityId))];
  const partenaires = await (await prismaOrg()).db.referrer.findMany({ where: { id: { in: ids } }, select: { id: true, nom: true, agence: true, type: true } });
  const parId = new Map(partenaires.map((p) => [p.id, p]));

  // Quand l'IA choisit elle-même HUMAIN, agent.ts écrit deux lignes : l'échange (« je vérifie »)
  // puis le passage de main (avec la raison). On les fusionne en un seul « à reprendre ».
  const humainEnAttente = new Map<string, { resume: string; recu: string; envoye: string; quand: Date }>();

  for (const l of lignes) {
    const c = (l.changes ?? {}) as { action?: string; resume?: string; recu?: string; envoye?: string; raison?: string };
    const lu = lireSummaryIa(l.summary, prefixe);
    const action = c.action ?? lu.action ?? "REPONDRE";
    const p = parId.get(l.entityId);
    const qui = p ? `${p.nom}${p.agence ? ` (${p.agence})` : ""}` : "Partenaire inconnu";

    if (action === "HUMAIN" && c.raison === undefined && c.envoye !== undefined) {
      humainEnAttente.set(l.entityId, { resume: court(c.resume), recu: court(c.recu), envoye: court(c.envoye), quand: l.createdAt });
      continue;
    }

    ia.parAction[action] = (ia.parAction[action] ?? 0) + 1;
    if (action === "HUMAIN") {
      const avant = humainEnAttente.get(l.entityId);
      humainEnAttente.delete(l.entityId);
      ia.aReprendre.push({
        qui,
        type: p?.type,
        action,
        resume: avant?.resume ?? "",
        recu: avant?.recu || court(lu.reste),
        envoye: avant?.envoye ?? "",
        detail: (typeof c.raison === "string" ? c.raison : "") || lu.detail,
        quand: l.createdAt,
      });
      continue;
    }

    const e: EchangeIa = { qui, type: p?.type, action, resume: court(c.resume) || court(lu.reste), recu: court(c.recu), envoye: court(c.envoye), detail: court(lu.detail, 300), quand: l.createdAt };
    if (action === "CLIENT_REFERE") ia.clientsReferes.push(e);
    else if (action === "CONFIRMER_RDV") ia.rdvPlanifies.push(e);
    else if (action === "ENTENTE") ia.ententesAEnvoyer.push(e);
    else ia.conversations.push(e);
  }
  // Ligne « HUMAIN » sans passage de main enregistré (rare) : quand même à reprendre.
  for (const [id, h] of humainEnAttente) {
    const p = parId.get(id);
    ia.parAction.HUMAIN = (ia.parAction.HUMAIN ?? 0) + 1;
    ia.aReprendre.push({ qui: p ? `${p.nom}${p.agence ? ` (${p.agence})` : ""}` : "Partenaire inconnu", type: p?.type, action: "HUMAIN", ...h, detail: "" });
  }
  return ia;
}

/** true si le résumé est parti (ou que la journée est réglée sans rien à dire). */
export async function envoyerResumeMatin(maintenant = new Date()): Promise<boolean> {
  if (process.env.RESUME_MATIN === "false") return false;
  const { jour, heure: h } = partiesQuebec(maintenant);
  if (h < HEURE_RESUME) return false;
  const key = `resume-matin:${jour}`;
  const { db, orgId } = await prismaOrg();
  if ((await reglagesDe(orgId).lire(key)) !== null) return false;
  // Réservation AVANT l'envoi (2026-11-20) : n8n /jobs et le cron passent parfois à la même seconde ; avant, les deux
  // lisaient « pas encore envoyé » et l'admin recevait le résumé en double. La clé est unique (organizationId, key) :
  // le second passage échoue ici et n'envoie rien. Échec d'envoi → réservation retirée, nouvel essai au passage suivant.
  try {
    await db.appSetting.create({ data: { organizationId: orgId, key, value: maintenant.toISOString() } });
  } catch {
    return false;
  }
  try {
    const donnees = await collecterResume(maintenant);
    if (!resumeVide(donnees)) {
      const lien = urlApp();
      const { sujet, html } = courrielResume(donnees, lien);
      if (process.env.NOTIFY_ADMIN_EMAIL) await sendEmail({ to: process.env.NOTIFY_ADMIN_EMAIL, subject: sujet, html, envoi: { categorie: "INTERNE", automatique: true, source: "résumé du matin partenaires" } });
    }
    return !resumeVide(donnees);
  } catch (e) {
    await db.appSetting.deleteMany({ where: { organizationId: orgId, key } }).catch(() => null);
    throw e;
  }
}
