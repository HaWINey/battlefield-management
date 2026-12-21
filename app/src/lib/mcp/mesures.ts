/**
 * Mesures du connecteur MCP : durée et taille de chaque appel d'outil, gardées en mémoire (les 2 000 derniers appels du
 * processus, remis à zéro à chaque déploiement). Sert à mesurer au lieu de deviner : quels outils sont lents ou lourds.
 * Aucune donnée d'affaires n'est gardée (nom de l'outil, durée, taille, réussite), et chaque entreprise ne voit que les siennes.
 */
export interface MesureAppel {
  orgId: string;
  outil: string;
  ms: number;
  octets: number;
  ok: boolean;
  le: number;
}

const MAX = 2000;
const tampon: MesureAppel[] = [];

export function noterAppel(m: MesureAppel): void {
  tampon.push(m);
  if (tampon.length > MAX) tampon.splice(0, tampon.length - MAX);
}

export interface ResumeOutil {
  outil: string;
  appels: number;
  echecs: number;
  msMoyen: number;
  msMax: number;
  octetsMoyen: number;
  octetsMax: number;
}

/** Fonction pure (testée) : résumé par outil, les plus coûteux en temps total d'abord. */
export function resumer(mesures: readonly MesureAppel[]): ResumeOutil[] {
  const par = new Map<string, MesureAppel[]>();
  for (const m of mesures) par.set(m.outil, [...(par.get(m.outil) ?? []), m]);
  return [...par]
    .map(([outil, l]) => ({
      outil,
      appels: l.length,
      echecs: l.filter((m) => !m.ok).length,
      msMoyen: Math.round(l.reduce((s, m) => s + m.ms, 0) / l.length),
      msMax: Math.max(...l.map((m) => m.ms)),
      octetsMoyen: Math.round(l.reduce((s, m) => s + m.octets, 0) / l.length),
      octetsMax: Math.max(...l.map((m) => m.octets)),
    }))
    .sort((a, b) => b.msMoyen * b.appels - a.msMoyen * a.appels);
}

export function mesuresDe(orgId: string, depuisMinutes?: number): { depuis: string | null; appels: number; parOutil: ResumeOutil[]; derniers: { outil: string; ms: number; octets: number; ok: boolean; le: string }[] } {
  const seuil = depuisMinutes && depuisMinutes > 0 ? Date.now() - depuisMinutes * 60_000 : 0;
  const l = tampon.filter((m) => m.orgId === orgId && m.le >= seuil);
  return {
    depuis: l.length ? new Date(l[0].le).toISOString() : null,
    appels: l.length,
    parOutil: resumer(l),
    derniers: l.slice(-30).reverse().map((m) => ({ outil: m.outil, ms: m.ms, octets: m.octets, ok: m.ok, le: new Date(m.le).toISOString() })),
  };
}

/** Pour les tests. */
export function viderMesures(): void {
  tampon.length = 0;
}
