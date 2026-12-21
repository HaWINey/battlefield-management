"use server";

import { action } from "@/server/action";
import { revalidatePath } from "next/cache";
import type { LeadEntrepriseStatus, PermisStatut } from "@prisma/client";
import { statutPourAction, STATUTS_PAR_TYPE, type ActionLot, type TypeContact } from "@/lib/ventes/contacts";
import { setLeadsStatut } from "../admin/leads/actions";
import { changerStatutPermis } from "../admin/permis/actions";
import { setReferrerStatut, marquerContactFait as contactFaitPartenaire } from "../referencement/actions";
import { setSousTraitantStatut, marquerContactFait as contactFaitSousTraitant } from "../sous-traitants/actions";

interface Resultat {
  ok: boolean;
  error?: string;
  message?: string;
}

function lireCles(cles: string[]): Map<TypeContact, string[]> {
  const parType = new Map<TypeContact, string[]>();
  for (const c of cles.slice(0, 5000)) {
    const [t, id] = c.split(":");
    if (!id || !(t in STATUTS_PAR_TYPE)) continue;
    const l = parType.get(t as TypeContact) ?? [];
    l.push(id);
    parType.set(t as TypeContact, l);
  }
  return parType;
}

const estAdmin = (role: string) => role === "SUPERADMIN" || role === "ADMIN";

/** Change le statut propre d'un contact (menu déroulant de la rangée). */
export const changerStatutContact = action({ nom: "ventes.changerStatutContact", roles: ["ADMIN", "OFFICE"] }, () => async (_user, cle: string, statut: string): Promise<Resultat> => {
  const [type, id] = cle.split(":") as [TypeContact, string];
  if (!STATUTS_PAR_TYPE[type]?.some((s) => s.valeur === statut)) return { ok: false, error: "Statut invalide." };
  let r: { ok: boolean; error?: string };
  if (type === "rbq") r = await setLeadsStatut([id], statut as LeadEntrepriseStatus);
  else if (type === "permis") r = await changerStatutPermis([id], statut as PermisStatut);
  else if (type === "partenaire") r = await setReferrerStatut(id, statut as Parameters<typeof setReferrerStatut>[1]);
  else r = await setSousTraitantStatut(id, statut as Parameters<typeof setSousTraitantStatut>[1]);
  revalidatePath("/ventes");
  return r.ok ? { ok: true } : { ok: false, error: r.error ?? "Échec." };
});

/** Action commune sur une sélection mêlant les 4 sortes de contacts. */
export const actionLotContacts = action({ nom: "ventes.actionLotContacts", roles: ["ADMIN", "OFFICE"] }, () => async (user, cles: string[], action: ActionLot): Promise<Resultat> => {
  const parType = lireCles(cles);
  let faits = 0, ignores = 0;
  for (const [type, ids] of Array.from(parType.entries())) {
    if ((type === "rbq" || type === "permis") && !estAdmin(user.role)) { ignores += ids.length; continue; }
    const statut = statutPourAction(type, action);
    if (type === "soustraitant" && action === "contacte") {
      for (const id of ids) if ((await contactFaitSousTraitant(id)).ok) faits++;
      continue;
    }
    if (!statut) { ignores += ids.length; continue; }
    if (type === "rbq") { if ((await setLeadsStatut(ids, statut as LeadEntrepriseStatus)).ok) faits += ids.length; }
    else if (type === "permis") { if ((await changerStatutPermis(ids, statut as PermisStatut)).ok) faits += ids.length; }
    else if (type === "partenaire") {
      for (const id of ids) if ((await setReferrerStatut(id, statut as Parameters<typeof setReferrerStatut>[1])).ok) faits++;
      if (action === "contacte") for (const id of ids) await contactFaitPartenaire(id);
    } else {
      for (const id of ids) if ((await setSousTraitantStatut(id, statut as Parameters<typeof setSousTraitantStatut>[1])).ok) faits++;
    }
  }
  revalidatePath("/ventes");
  return { ok: true, message: `${faits} contact(s) mis à jour${ignores ? ` · ${ignores} sans objet` : ""}.` };
});

/** « Contact fait » (partenaire ou sous-traitant), avec relance facultative dans N jours. */
export const contactFaitContact = action({ nom: "ventes.contactFaitContact", roles: ["ADMIN", "OFFICE"] }, () => async (_user, cle: string, relanceJours?: number): Promise<Resultat> => {
  const [type, id] = cle.split(":");
  const jours = relanceJours && relanceJours > 0 && relanceJours <= 365 ? relanceJours : undefined;
  let r: { ok: boolean; error?: string };
  if (type === "partenaire") r = await contactFaitPartenaire(id, jours);
  else if (type === "soustraitant") r = await contactFaitSousTraitant(id, jours);
  else return { ok: false, error: "Sans objet pour ce contact." };
  revalidatePath("/ventes");
  return r.ok ? { ok: true, message: jours ? `Contact noté — relance dans ${jours} j.` : "Contact noté." } : { ok: false, error: r.error };
});
