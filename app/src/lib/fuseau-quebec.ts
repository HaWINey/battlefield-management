/** Heure de Québec : le conteneur tourne en UTC, donc jamais de getHours()/setHours() pour une heure « locale ». */
const FUSEAU = "America/Toronto";

/** Date et heure civiles à Québec pour un instant donné. */
export function partiesQuebec(d: Date): { annee: number; mois: number; jour: number; heure: number; minute: number } {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: FUSEAU, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d);
  const v = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0);
  return { annee: v("year"), mois: v("month"), jour: v("day"), heure: v("hour") % 24, minute: v("minute") };
}

/** Instant UTC de « AAAA-MM-JJ hh:mm, heure de Québec » (gère l'heure normale et l'heure avancée). */
export function instantQuebec(annee: number, mois: number, jour: number, heure: number, minute = 0): Date {
  const vise = Date.UTC(annee, mois - 1, jour, heure, minute);
  let t = vise;
  for (let i = 0; i < 2; i++) {
    const q = partiesQuebec(new Date(t));
    t += vise - Date.UTC(q.annee, q.mois - 1, q.jour, q.heure, q.minute);
  }
  return new Date(t);
}

const deux = (n: number) => String(n).padStart(2, "0");
const JOUR_SEUL = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Jour civil à Québec (AAAA-MM-JJ) d'un instant (défaut : maintenant). Pur : marche aussi dans le navigateur. */
export function aujourdhuiQuebec(d: Date = new Date()): string {
  const p = partiesQuebec(d);
  return `${p.annee}-${deux(p.mois)}-${deux(p.jour)}`;
}

/** Vrai si l'instant tombe pile à minuit UTC : c'est une DATE sans heure (`new Date("AAAA-MM-JJ")`), pas un instant. */
export function estMinuitUtc(d: Date): boolean {
  return d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
}

/**
 * Date d'une pièce comptable : MIDI UTC de son jour de Québec (même jour en UTC et à Québec, quelle que soit la saison).
 *  - rien → aujourd'hui à Québec ;
 *  - « AAAA-MM-JJ » ou un instant pile à minuit UTC → ce jour-là, tel quel (même règle que `jourEcheance`) ;
 *  - tout autre instant → son jour à Québec (une dépense saisie à 21 h le 30 reste du 30, pas du 1er).
 * Une date invalide est rendue telle quelle (l'appelant la refuse comme avant).
 */
export function jourComptable(v?: string | Date | null): Date {
  if (v === undefined || v === null || v === "") return midiUtc(aujourdhuiQuebec());
  let d: Date;
  if (typeof v === "string") {
    const m = JOUR_SEUL.exec(v.trim());
    if (m) {
      const midi = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
      return midi.toISOString().slice(0, 10) === m[0] ? midi : new Date(NaN); // « 2026-02-30 » : invalide, pas le 2 mars
    }
    d = new Date(v);
  } else {
    d = v;
  }
  if (Number.isNaN(d.getTime())) return new Date(d.getTime());
  return midiUtc(estMinuitUtc(d) ? d.toISOString().slice(0, 10) : aujourdhuiQuebec(d));
}

/** Midi UTC d'un jour AAAA-MM-JJ. */
export function midiUtc(jour: string): Date {
  return new Date(`${jour}T12:00:00.000Z`);
}

/** Jour AAAA-MM-JJ décalé de n jours (calcul sur le calendrier, sans fuseau). */
export function decalerJour(jour: string, n: number): string {
  const [a, m, j] = jour.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, j + n)).toISOString().slice(0, 10);
}

/**
 * Bornes d'INSTANTS d'un jour de Québec : [début, fin[ (fin = minuit du lendemain à Québec, exclue). Pour filtrer des
 * instants (pointage, heures) : PAS pour des dates de pièces comptables, qui sont à midi ou minuit UTC (voir jourComptable).
 */
export function debutJourQuebec(jour: string): Date {
  const [a, m, j] = jour.split("-").map(Number);
  return instantQuebec(a, m, j, 0);
}
export function finJourQuebec(jour: string): Date {
  return debutJourQuebec(decalerJour(jour, 1));
}

/** Lundi (AAAA-MM-JJ) de la semaine d'un jour AAAA-MM-JJ. */
export function lundiDe(jour: string): string {
  const [a, m, j] = jour.split("-").map(Number);
  const dow = (new Date(Date.UTC(a, m - 1, j)).getUTCDay() + 6) % 7; // lundi = 0
  return decalerJour(jour, -dow);
}
