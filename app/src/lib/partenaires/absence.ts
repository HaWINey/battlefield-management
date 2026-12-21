/**
 * Réponses automatiques d'absence (« Réponse automatique : … », « en congé jusqu'au … »).
 * Bug du 2026-11-05 : l'IA répondait à ces messages et envoyait l'entente (une partenaire en
 * formation, une autre en congé de maternité). Une absence n'est PAS une réponse :
 * pas d'IA, la séquence continue, décalée après la date de retour; absence longue
 * (congé de maternité/parental, retour dans plus de 60 jours) → séquence arrêtée et tâche
 * « recontacter » à la date de retour.
 */

const SUJET_AUTO = /^\s*(r[ée]ponse automatique|automatic reply|auto[-\s]?reply|auto[-\s]?r[ée]ponse|absence|absent|out of office|ooo\b|en cong[ée]|message d'absence|autoreply)/i;
const CORPS_AUTO = [
  /je suis (pr[ée]sentement|actuellement)? ?(absente?|en cong[ée]|en vacances|en formation|à l'ext[ée]rieur du bureau)/i,
  /(notre [ée]quipe|nous) (sera|serons|est|sommes) (en formation|en vacances|fermée?s?|absente?s?)/i,
  /(de retour|je serai de retour|nous serons de retour|à mon retour|à notre retour|nous r[ée]pondrons à vos messages)/i,
  /out of (the )?office|i am (currently )?(away|out)|on (vacation|leave)/i,
  /cong[ée] (de maternit[ée]|parental|de paternit[ée])/i,
];

export function estReponseAutomatique(m: { sujet?: string | null; corps: string; entetes?: boolean }): boolean {
  if (m.entetes) return true;
  if (SUJET_AUTO.test(m.sujet ?? "")) return true;
  const court = m.corps.slice(0, 1500);
  // Le corps seul : au moins 2 indices (une vraie réponse peut dire « je suis de retour »).
  return CORPS_AUTO.filter((r) => r.test(court)).length >= 2;
}

const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MOIS_RE = "(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)";
const idxMois = (m: string) => MOIS.findIndex((x) => x.normalize("NFD").replace(/\p{M}/gu, "") === m.toLowerCase().normalize("NFD").replace(/\p{M}/gu, ""));

/**
 * Date de retour annoncée (heure de Québec ≈ 10 h ce jour-là), ou null.
 * « le lundi 9 novembre », « jusqu'au 4, 5 et 6 novembre 2026 » (prend le dernier jour),
 * « jusqu'en novembre prochain » (1er du mois, l'an prochain si ce mois est passé ou « prochain »).
 */
export function dateRetour(corps: string, maintenant: Date): Date | null {
  const t = corps.slice(0, 2000).toLowerCase();
  const an0 = maintenant.getUTCFullYear();
  const candidats: Date[] = [];
  // « 4, 5 et 6 novembre 2026 » / « lundi 9 novembre »
  const reJour = new RegExp(`(\\d{1,2})(?:\\s*(?:,|et|au|-|à)\\s*(\\d{1,2}))*\\s+${MOIS_RE}(?:\\s+(\\d{4}))?`, "giu");
  for (const m of t.matchAll(reJour)) {
    const sansAn = m[4] ? m[0].slice(0, m[0].lastIndexOf(m[4])) : m[0];
    const nums = (sansAn.match(/\d{1,2}/g) ?? []).map(Number).filter((n) => n >= 1 && n <= 31);
    if (!nums.length) continue;
    const jour = Math.max(...nums);
    const mois = idxMois(m[3]);
    const an = m[4] ? Number(m[4]) : an0;
    let d = new Date(Date.UTC(an, mois, jour, 15));
    if (!m[4] && d.getTime() < maintenant.getTime() - 86_400_000) d = new Date(Date.UTC(an + 1, mois, jour, 15));
    candidats.push(d);
  }
  // « jusqu'en novembre prochain » / « jusqu'à la fin de mars »
  const reMois = new RegExp(`(?:jusqu'en|jusqu'à|en|d'ici)\\s+(?:la fin d[e']\\s*)?${MOIS_RE}(\\s+prochain)?(?:\\s+(\\d{4}))?`, "giu");
  for (const m of t.matchAll(reMois)) {
    const mois = idxMois(m[1]);
    let an = m[3] ? Number(m[3]) : an0;
    if (!m[3] && (m[2] || mois < maintenant.getUTCMonth() || (mois === maintenant.getUTCMonth() && /prochain/.test(m[0])))) an = an0 + 1;
    candidats.push(new Date(Date.UTC(an, mois, 1, 15)));
  }
  const futurs = candidats.filter((d) => d.getTime() > maintenant.getTime() - 86_400_000);
  if (!futurs.length) return null;
  return new Date(Math.max(...futurs.map((d) => d.getTime())));
}

/** Absence longue : congé parental, ou retour dans plus de 60 jours. */
export function absenceLongue(corps: string, retour: Date | null, maintenant: Date): boolean {
  if (/cong[ée] (de maternit[ée]|parental|de paternit[ée])|sabbatique|ann[ée]e de cong[ée]/i.test(corps)) return true;
  return !!retour && retour.getTime() - maintenant.getTime() > 60 * 86_400_000;
}

/**
 * « Mon adresse courriel a changé… me joindre à X » → la nouvelle adresse (≠ l'actuelle), ou null.
 * Vu le 2026-11-05 chez Multi-Prêts (réponse automatique de changement d'adresse).
 */
export function nouvelleAdresse(corps: string, actuelle: string | null, notreCourriel: string | null = null): string | null {
  const t = corps.slice(0, 3000);
  if (!/(changement d.adresse|adresse (courriel|[ée]lectronique|e-?mail) (a chang[ée]|est maintenant)|nouvelle adresse|new (e-?mail )?address|has changed|me joindre (maintenant )?à|ne (sera|est) plus (valide|active|utilis[ée]e))/i.test(t)) return null;
  const vieille = (actuelle ?? "").trim().toLowerCase();
  const trouvees = Array.from(t.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)).map((m) => m[0].toLowerCase().replace(/\.$/, ""));
  // Jamais une de NOS adresses (même domaine que le courriel de l'entreprise).
  const notreDomaine = (notreCourriel ?? "").toLowerCase().split("@")[1] ?? "";
  return trouvees.find((a) => a !== vieille && !(notreDomaine && a.endsWith(`@${notreDomaine}`))) ?? null;
}

/** Décalage (ms) à appliquer aux relances pour que la première parte le lendemain du retour. */
export function decalageReprise(reprise: Date | null, premiereRelance: Date | null): number {
  if (!reprise || !premiereRelance) return 0;
  return Math.max(0, reprise.getTime() + 86_400_000 - premiereRelance.getTime());
}
