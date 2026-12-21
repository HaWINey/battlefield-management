/**
 * L6-06 — avenants vus du téléphone du chantier (/m/rapport/<projet>). Module NEUTRE (importé par un composant client) :
 * aucune lecture de base ici. Le montant n'est rempli que pour les rôles des finances (null sinon, jamais affiché).
 */

export type StatutAvenant = "BROUILLON" | "ENVOYE" | "ACCEPTE" | "REFUSE";

export interface AvenantTerrainVue {
  id: string;
  numero: string;
  description: string;
  impactJours: number;
  statut: StatutAvenant;
  /** null : pas un rôle des finances. */
  montant: number | null;
  envoyeLe: string | null;
}

export type CleEtatAvenant = "a_chiffrer" | "a_signer" | "envoye" | "signe" | "refuse";

/**
 * État lisible par toute l'équipe (sans montant) et actions du bureau permises. PUR.
 * `actions` : chiffrer / faire signer / envoyer, tant que l'avenant n'est ni signé ni refusé.
 */
export function etatAvenantTerrain(a: Pick<AvenantTerrainVue, "statut" | "montant" | "envoyeLe">): { cle: CleEtatAvenant; libelle: string; actions: boolean } {
  if (a.statut === "ACCEPTE") return { cle: "signe", libelle: "Signé : travaux permis", actions: false };
  if (a.statut === "REFUSE") return { cle: "refuse", libelle: "Refusé : ne pas faire ces travaux", actions: false };
  if (a.statut === "ENVOYE") return { cle: "envoye", libelle: "Attend la signature du client", actions: true };
  // BROUILLON : le terrain ne sait pas s'il est chiffré (montant caché) ; le bureau le voit.
  if (a.montant != null && a.montant > 0) return { cle: "a_signer", libelle: "Chiffré : à faire signer", actions: true };
  return { cle: "a_chiffrer", libelle: a.montant == null ? "Pas encore signé : le bureau s'en occupe" : "À chiffrer", actions: true };
}

/** Ordre d'affichage : ce qui attend une action d'abord, puis signés, puis refusés ; à l'intérieur, le plus ancien d'abord (ordre reçu). PUR. */
export function trierAvenantsTerrain<T extends Pick<AvenantTerrainVue, "statut" | "montant" | "envoyeLe">>(l: T[]): T[] {
  const rang = (a: T) => ({ a_chiffrer: 0, a_signer: 0, envoye: 1, signe: 2, refuse: 3 })[etatAvenantTerrain(a).cle];
  return l.map((a, i) => ({ a, i })).sort((x, y) => rang(x.a) - rang(y.a) || x.i - y.i).map((x) => x.a);
}
