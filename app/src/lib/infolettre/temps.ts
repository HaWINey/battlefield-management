/**
 * Calendrier de l'infolettre (heure de Québec) : préparée le dimanche 18 h, envoyée le mardi 9 h.
 */
const FUSEAU = "America/Toronto"; // même heure que Québec

/** Décalage (ms) entre l'heure de Québec et UTC à cet instant (négatif : Québec est en retard). */
function decalage(d: Date): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: FUSEAU, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  const local = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return local - Math.floor(d.getTime() / 1000) * 1000;
}

/** Instant UTC correspondant à `heure` h le jour (heure de Québec) qui contient `jour`. */
function aHeureQuebec(jour: { an: number; mois: number; date: number }, heure: number): Date {
  const approx = new Date(Date.UTC(jour.an, jour.mois, jour.date, heure));
  const d = new Date(approx.getTime() - decalage(approx));
  // Changement d'heure entre l'approximation et le résultat : on recorrige une fois.
  return new Date(approx.getTime() - decalage(d));
}

function jourQuebec(d: Date): { an: number; mois: number; date: number; semaine: number } {
  const q = new Date(d.getTime() + decalage(d));
  return { an: q.getUTCFullYear(), mois: q.getUTCMonth(), date: q.getUTCDate(), semaine: q.getUTCDay() };
}

/** Prochain `jourSemaine` (0 = dimanche) à `heure` h, heure de Québec, strictement après `apres`. */
export function prochain(jourSemaine: number, heure: number, apres: Date): Date {
  const j = jourQuebec(apres);
  for (let i = 0; i < 8; i++) {
    const base = new Date(Date.UTC(j.an, j.mois, j.date + i));
    if (base.getUTCDay() !== jourSemaine) continue;
    const t = aHeureQuebec({ an: base.getUTCFullYear(), mois: base.getUTCMonth(), date: base.getUTCDate() }, heure);
    if (t.getTime() > apres.getTime()) return t;
  }
  return aHeureQuebec({ an: j.an, mois: j.mois, date: j.date + 7 }, heure);
}

export const prochainePreparation = (apres: Date) => prochain(0, 18, apres);
export const prochainEnvoi = (apres: Date) => prochain(2, 9, apres);

/** « 10 novembre 2026 » */
export function dateLongue(d: Date): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: FUSEAU, day: "numeric", month: "long", year: "numeric" }).format(d);
}

/** Mois (0-11) à Québec. */
export const moisQuebec = (d: Date) => jourQuebec(d).mois;
