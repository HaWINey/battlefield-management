/**
 * Mesures REEKON en texte lisible pour l'écran (pi-po ET mm). Module neutre (ni « use client » ni serveur) :
 * utilisable par les composants du dossier et par l'intégrateur.
 */

import { afficherMesure } from "@/lib/fiches/mesure-libre";
import type { EtatOutil } from "@/lib/reekon/connexion";
import { LIBELLES_GENRE, LIBELLES_REFERENCE, libelleGroupe, texteDegres, umVersMm, type CoteMesure, type MesureReekon } from "@/lib/reekon/protocole";

const nombre = (v: number, d = 2) => new Intl.NumberFormat("fr-CA", { maximumFractionDigits: d }).format(v);

/** mm (peut être négatif) → « 12' 7 1/2" · 3848 mm ». */
export function texteLongueur(mm: number): string {
  const signe = mm < 0 ? "-" : "";
  const abs = Math.abs(mm);
  const pipo = abs === 0 ? "0\"" : afficherMesure(abs, "pi-po");
  return `${signe}${pipo} · ${signe}${new Intl.NumberFormat("fr-CA").format(abs)} mm`;
}

/** Lame en direct (µm, ou null) → texte. */
export function texteLame(um: number | null): string {
  return um === null ? "—" : texteLongueur(umVersMm(um));
}

const texteCote = (c: CoteMesure, nom: string) =>
  `${nom} : ${texteLongueur(c.mm)} (${c.source === "LASER" ? "laser" : "ruban"}${c.tangageDeg !== null ? `, inclinaison ${texteDegres(c.tangageDeg)}` : ""})`;

export interface MesureLisible {
  genre: string;
  /** Valeur principale, en gros. */
  principal: string;
  /** Détails, une ligne chacun. */
  details: string[];
  /** « ruban » / « laser ». */
  source: string;
  reference: string;
  /** « Défaut · A », « Groupe 2 · C ». */
  etiquette: string;
}

export function decrireMesure(m: MesureReekon): MesureLisible {
  const details: string[] = [];
  let principal: string;
  switch (m.genre) {
    case "LONGUEUR":
      principal = texteLongueur(m.mm);
      if (m.relatif) details.push(`Mode relatif (zéro posé à ${texteLongueur(umVersMm(m.zeroRelatifUm))})`);
      if (m.centre) details.push("Mode centre : moitié de la distance mesurée");
      if (m.decalageUm) details.push(`Décalage de référence inclus : ${texteLongueur(umVersMm(m.decalageUm))}`);
      break;
    case "NIVEAU":
      principal = `${texteDegres(m.angleDeg)} · ${nombre(m.pente.pourcent)} % · ${nombre(m.pente.mmParM, 1)} mm/m`;
      details.push(`${nombre(m.pente.poParPi, 3)} po/pi`);
      if (m.cible && m.cibleDeg !== null) details.push(`Écart avec la cible de ${texteDegres(m.cibleDeg)}${m.sous ? " (entre le niveau et la cible)" : ""}`);
      break;
    case "NIVEAU_2_AXES":
    case "APLOMB":
      principal = `${m.genre === "APLOMB" ? "Aplomb" : "Niveau"} : ${texteDegres(m.rouleDeg)} / ${texteDegres(m.tangageDeg)}`;
      details.push("Premier axe (bulle à droite = positif) / second axe (bulle en haut = positif)");
      if (m.cible) details.push(`Écart avec la cible (${m.cibleRouleDeg !== null ? texteDegres(m.cibleRouleDeg) : "?"} / ${m.cibleTangageDeg !== null ? texteDegres(m.cibleTangageDeg) : "?"})`);
      break;
    case "AIRE":
      principal = `${nombre(m.m2, 3)} m² · ${nombre(m.pi2, 2)} pi²`;
      m.cotes.forEach((c, i) => details.push(texteCote(c, `Côté ${i + 1}`)));
      break;
    case "VOLUME":
      principal = `${nombre(m.m3, 3)} m³ · ${nombre(m.pi3, 2)} pi³`;
      m.cotes.forEach((c, i) => details.push(texteCote(c, `Côté ${i + 1}`)));
      break;
    case "POINT_A_POINT":
      principal = texteLongueur(m.mm);
      details.push(texteCote(m.a, "Point A"), texteCote(m.b, "Point B"));
      if (m.ecartCapDeg !== null) details.push(`Écart de direction entre A et B : ${texteDegres(m.ecartCapDeg, 1)}`);
      break;
    case "INDIRECT_LONGUEUR":
    case "INDIRECT_HAUTEUR":
      principal = texteLongueur(m.mm);
      details.push(`Tir de ${texteLongueur(umVersMm(m.distanceUm))} incliné de ${texteDegres(m.angleDeg)}`);
      break;
    case "GABARIT":
      principal = `${texteLongueur(m.mm)} · ${texteDegres(m.angleDeg)}`;
      details.push("Point de gabarit (accessoire REEKON), lame depuis son zéro");
      break;
  }
  return {
    genre: LIBELLES_GENRE[m.genre],
    principal,
    details,
    source: m.source === "LASER" ? "laser" : "ruban",
    reference: LIBELLES_REFERENCE[m.reference],
    etiquette: `${libelleGroupe(m.groupe)} · ${m.lettre}`,
  };
}

export const LIBELLES_ETAT: Record<EtatOutil, string> = {
  absent: "Bluetooth web absent",
  debranche: "Débranché",
  recherche: "Choix de l'outil…",
  connexion: "Connexion…",
  synchro: "Lecture de la mémoire…",
  pret: "Branché, en direct",
  erreur: "Problème",
};
