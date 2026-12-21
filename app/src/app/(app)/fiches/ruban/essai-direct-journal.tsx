"use client";

import { useEffect } from "react";
import { entreeDirecte } from "@/lib/reekon/journal-direct";
import { decrireMesure } from "../reekon/affichage";
import { EssaiDirect } from "../reekon/essai-direct";
import { noterOutil } from "../reekon/outils-actions";
import { useOutilReekon } from "../reekon/use-outil-reekon";
import { envoyerJournal, noterPrise } from "../[id]/croquis/ruban";

/** Essai du Bluetooth direct : chaque mesure reçue est gardée au journal (cible « essai »), l'outil branché est noté. */
export function EssaiDirectJournal() {
  const { infos, pile, branche } = useOutilReekon();
  const identifiant = infos?.identifiant, micrologiciel = infos?.micrologiciel, nom = infos?.nom;
  useEffect(() => {
    if (!branche || !infos) return;
    // Une écriture par branchement (la pile n'est pas une dépendance : elle bouge sans cesse).
    void noterOutil({ ...infos, pile }).catch(() => { /* au mieux : la liste des outils n'est qu'un aide-mémoire */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branche, identifiant, micrologiciel, nom]);
  return (
    <EssaiDirect surMesure={(m, r) => {
      const { mm, direct } = entreeDirecte(m, r.infos.identifiant, r.enDirect);
      noterPrise(null, { cible: "essai", mm, texteBrut: decrireMesure(m).principal.slice(0, 80), source: m.source, suite: "ESSAI", direct });
      void envoyerJournal(null);
    }} />
  );
}
