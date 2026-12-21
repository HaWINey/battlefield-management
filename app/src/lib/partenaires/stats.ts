/**
 * Statistiques de la campagne de référencement (partenaires).
 * Fonction pure `calculerStatsPartenaires` (testable) + chargement Prisma `chargerStatsPartenaires`.
 *
 * Définitions (dénominateur = partenaires contactés, c.-à-d. au moins un message SORTANT) :
 *  - réponse      : vraie réponse (derniereReponseAt, posé seulement pour une vraie réponse) ou clic « Ça m'intéresse »
 *  - auto-réponse : message ENTRANT reçu mais aucune vraie réponse (absence, changement d'adresse…)
 *  - stop         : désabonné (emailOptOut : texto STOP, lien de désabonnement)
 *  - pas intéressé: INACTIF sans désabonnement (refus poli)
 *  - intéressé    : statut INTERESSE / ACTIF, clic d'intérêt, appel prévu ou entente
 */
import { prismaOrg } from "@/lib/organisation/db";

export interface PartenaireStatsInput {
  id: string;
  type: string;
  statut: string;
  emailOptOut: boolean;
  interesseAt: Date | null;
  appelPrevuAt: Date | null;
  derniereReponseAt: Date | null;
  messages: { canal: string; sens: string; createdAt: Date }[];
  ententes: { statut: string; envoyeeAt: Date; signeeAt: Date | null }[];
}

export interface Entonnoir {
  total: number;
  contactes: number;
  reponses: number;
  autoReponses: number;
  stops: number;
  pasInteresses: number;
  interesses: number;
  appels: number;
  ententesEnvoyees: number;
  ententesSignees: number;
}

export interface LigneType extends Entonnoir {
  type: string;
}

export interface StatsPartenaires {
  global: Entonnoir;
  parType: LigneType[];
  /** Messages envoyés / réponses par canal (la réponse est comptée sur le canal de la 1re vraie réponse). */
  parCanal: { canal: string; envoyes: number; contactes: number; reponses: number; stops: number }[];
  /** Étape du suivi (envoi groupé courriel + texto) après laquelle le partenaire a répondu : 1 = dès le premier envoi. */
  reponseApresMessage: { rang: number; reponses: number }[];
  /** Délai médian (heures) entre le 1er envoi et la 1re réponse. */
  delaiMedianHeures: number | null;
  /** Activité par jour (fuseau Québec), du plus ancien au plus récent. */
  parJour: { jour: string; envoyes: number; reponses: number; stops: number }[];
  messagesEnvoyes: number;
  messagesRecus: number;
}

const vide = (): Entonnoir => ({
  total: 0, contactes: 0, reponses: 0, autoReponses: 0, stops: 0, pasInteresses: 0,
  interesses: 0, appels: 0, ententesEnvoyees: 0, ententesSignees: 0,
});

const jourQc = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(d);

export function calculerStatsPartenaires(rows: PartenaireStatsInput[], maintenant = new Date(), nbJours = 14): StatsPartenaires {
  const global = vide();
  const parType = new Map<string, LigneType>();
  const canaux = new Map<string, { canal: string; envoyes: number; contactes: number; reponses: number; stops: number }>();
  const rangs = new Map<number, number>();
  const delais: number[] = [];
  const jours = new Map<string, { jour: string; envoyes: number; reponses: number; stops: number }>();
  for (let i = nbJours - 1; i >= 0; i--) {
    const j = jourQc(new Date(maintenant.getTime() - i * 86_400_000));
    jours.set(j, { jour: j, envoyes: 0, reponses: 0, stops: 0 });
  }
  let messagesEnvoyes = 0, messagesRecus = 0;
  const canal = (c: string) => {
    if (!canaux.has(c)) canaux.set(c, { canal: c, envoyes: 0, contactes: 0, reponses: 0, stops: 0 });
    return canaux.get(c)!;
  };

  for (const r of rows) {
    const t = r.type || "Autre";
    if (!parType.has(t)) parType.set(t, { type: t, ...vide() });
    const cibles = [global, parType.get(t)!];
    const inc = (k: keyof Entonnoir) => cibles.forEach((c) => c[k]++);
    inc("total");

    const msgs = [...r.messages].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const sortants = msgs.filter((m) => m.sens === "SORTANT");
    const entrants = msgs.filter((m) => m.sens === "ENTRANT");
    messagesEnvoyes += sortants.length;
    messagesRecus += entrants.length;
    for (const m of sortants) {
      canal(m.canal).envoyes++;
      const j = jours.get(jourQc(m.createdAt));
      if (j) j.envoyes++;
    }
    for (const c of new Set(sortants.map((m) => m.canal))) canal(c).contactes++;

    const ententeSignee = r.ententes.some((e) => e.statut === "SIGNEE");
    const ententeEnvoyee = r.ententes.some((e) => e.statut !== "ANNULEE");
    const contacte = sortants.length > 0 || ententeEnvoyee;
    if (!contacte) continue;
    inc("contactes");

    const vraieReponse = !!r.derniereReponseAt || !!r.interesseAt || ententeSignee;
    if (vraieReponse) {
      inc("reponses");
      // 1re réponse : 1er message entrant après le 1er envoi (sinon la date de réponse/intérêt).
      const debut = sortants[0]?.createdAt;
      const premier = entrants.find((m) => !debut || m.createdAt >= debut);
      const quand = premier?.createdAt ?? r.interesseAt ?? r.derniereReponseAt;
      if (premier) canal(premier.canal).reponses++;
      if (debut && quand) {
        delais.push((quand.getTime() - debut.getTime()) / 3_600_000);
        // Étape du suivi : envois à moins de 6 h d'écart (courriel + texto du même jour) = une seule étape.
        let rang = 0, precedent = -Infinity;
        for (const m of sortants) {
          if (m.createdAt > quand) break;
          if (m.createdAt.getTime() - precedent > 6 * 3_600_000) rang++;
          precedent = m.createdAt.getTime();
        }
        if (rang > 0) rangs.set(rang, (rangs.get(rang) ?? 0) + 1);
      }
      if (quand) {
        const j = jours.get(jourQc(quand));
        if (j) j.reponses++;
      }
    } else if (entrants.length > 0) {
      inc("autoReponses");
    }

    if (r.emailOptOut) {
      inc("stops");
      const dernier = entrants[entrants.length - 1];
      if (dernier) canal(dernier.canal).stops++;
      const j = dernier && jours.get(jourQc(dernier.createdAt));
      if (j) j.stops++;
    } else if (r.statut === "INACTIF") inc("pasInteresses");

    if (r.statut === "INTERESSE" || r.statut === "ACTIF" || r.interesseAt || r.appelPrevuAt || ententeEnvoyee) inc("interesses");
    if (r.appelPrevuAt) inc("appels");
    if (ententeEnvoyee) inc("ententesEnvoyees");
    if (ententeSignee) inc("ententesSignees");
  }

  delais.sort((a, b) => a - b);
  const mediane = delais.length
    ? delais.length % 2
      ? delais[(delais.length - 1) / 2]
      : (delais[delais.length / 2 - 1] + delais[delais.length / 2]) / 2
    : null;

  return {
    global,
    parType: [...parType.values()].filter((l) => l.contactes > 0).sort((a, b) => b.contactes - a.contactes),
    parCanal: [...canaux.values()].sort((a, b) => b.envoyes - a.envoyes),
    reponseApresMessage: [...rangs.entries()].sort((a, b) => a[0] - b[0]).map(([rang, reponses]) => ({ rang, reponses })),
    delaiMedianHeures: mediane,
    parJour: [...jours.values()],
    messagesEnvoyes,
    messagesRecus,
  };
}

export async function chargerStatsPartenaires(maintenant = new Date()) {
  const [rows, enAttente] = await Promise.all([
    (await prismaOrg()).db.referrer.findMany({
      select: {
        id: true, type: true, statut: true, emailOptOut: true, interesseAt: true, appelPrevuAt: true, derniereReponseAt: true,
        messages: { select: { canal: true, sens: true, createdAt: true } },
        ententes: { select: { statut: true, envoyeeAt: true, signeeAt: true } },
      },
    }),
    (await prismaOrg()).db.scheduledJob.findMany({
      where: { type: "SUIVI_PARTENAIRE", status: "PENDING" },
      select: { runAt: true, payload: true },
    }),
  ]);
  const premiers = enAttente.filter((j) => (j.payload as { etape?: string } | null)?.etape === "j0");
  const prochain = enAttente.reduce<Date | null>((m, j) => (!m || j.runAt < m ? j.runAt : m), null);
  return {
    stats: calculerStatsPartenaires(rows as PartenaireStatsInput[], maintenant),
    file: { premiersMessages: premiers.length, relances: enAttente.length - premiers.length, prochainEnvoi: prochain },
  };
}
