"use client";

import { ChoixAttente, ChoixPriorite, ChoixResponsable, ChoixSuivi, type Attente, type Priorite } from "@/components/reglages-rapides";
import { setClientAttente, setClientPriorite, setClientResponsable, setClientSuivi } from "../actions";

interface Props {
  clientId: string;
  users: { id: string; label: string }[];
  responsableId: string | null;
  attenteDe: Attente;
  attenteNote: string | null;
  attenteDepuis: Date | null;
  prochainSuiviLe: Date | null;
  prochainSuiviNote: string | null;
  priorite: Priorite;
}

/** Réglages rapides de la fiche client (docs/plan/17) : un clic, pas de formulaire. */
export function ReglagesClient(props: Props) {
  const { clientId } = props;
  return (
    <div className="space-y-4 border-t pt-4">
      <ChoixResponsable users={props.users} actuel={props.responsableId} action={setClientResponsable.bind(null, clientId)} />
      <ChoixAttente de={props.attenteDe} note={props.attenteNote} depuis={props.attenteDepuis} action={setClientAttente.bind(null, clientId)} />
      <ChoixSuivi le={props.prochainSuiviLe} note={props.prochainSuiviNote} action={setClientSuivi.bind(null, clientId)} />
      <ChoixPriorite actuelle={props.priorite} action={setClientPriorite.bind(null, clientId)} />
    </div>
  );
}
