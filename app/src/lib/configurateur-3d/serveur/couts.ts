/**
 * Coûts des options (G4), côté serveur : prix internes des produits reliés aux finis (même source que la liste d'achat
 * 3D, serveur/chantier.ts → liensAchat). Pour l'éditeur de l'ÉQUIPE et le MCP seulement : jamais sur la page client,
 * dans un texto ni dans un courriel. L'appelant contrôle le rôle.
 */

import { coutsOptions, texteEcartCout, texteMontant, type CibleOption, type LiensPrix } from "../couts-options";
import type { Choix } from "../scene/schema";
import { liensAchat } from "./chantier";
import { pertesOrg } from "./estimation";
import { catalogueOrg, chargerConfigurateur, ErreurConfigurateur } from "./service";
import { zonesClient, rolesClient, stylesClient, mursClient } from "../scene/client";

/** Prix internes par fini (« famille/clé » → produit relié et prix ; null = aucun produit). */
export async function liensPrixOrg(): Promise<LiensPrix> {
  return Object.fromEntries(await liensAchat());
}

/**
 * Coûts des options d'un configurateur pour une sélection (défaut : choix par défaut de la version courante).
 * Résultat lisible : total, écart avec le défaut, et pour chaque option son écart (« + 1 240 $ coût » / « prix inconnu »).
 */
export async function coutsOptionsConfigurateur(id: string, opts: { choix?: Partial<Choix> | null; cibles?: CibleOption[] } = {}) {
  const c = await chargerConfigurateur(id);
  if (!c) throw new ErreurConfigurateur("Configurateur introuvable.");
  const [catalogue, pertes, liens] = await Promise.all([catalogueOrg({ inclureInactifs: true }), pertesOrg(), liensPrixOrg()]);
  const r = coutsOptions(c.scene, opts.choix ?? null, catalogue, pertes, liens, opts.cibles);
  const nomZone = new Map(zonesClient(c.scene).map((z) => [z.id, { titre: z.titre, v: new Map((z.variantes ?? []).map((v) => [v.id, v.titre])) }]));
  const roles = new Map(rolesClient(c.scene, catalogue).map((x) => [x.role as string, { titre: x.titre, f: new Map(x.finis.map((f) => [f.cle, f.nom])) }]));
  const styles = new Map(stylesClient(c.scene).map((s) => [s.cle as string, { titre: s.titre, v: new Map(s.valeurs.map((v) => [v.cle, v.nom])) }]));
  const murs = new Map(mursClient(c.scene, catalogue).map((m) => [m.id, { titre: m.nom, f: new Map(m.finis.map((f) => [f.cle, f.nom])) }]));
  const options = Object.entries(r.ecarts).map(([cle, ecart]) => {
    const [genre, choix, valeur] = cle.split(":");
    const g = genre === "variante" ? nomZone.get(choix) : genre === "fini" ? roles.get(choix) : genre === "style" ? styles.get(choix) : murs.get(choix);
    const nom = g ? ("v" in g ? g.v.get(valeur) : g.f.get(valeur)) : undefined;
    return { cle, choix: g?.titre ?? choix, option: nom ?? valeur, ecart, texte: texteEcartCout(ecart) };
  });
  return {
    titre: c.titre, version: c.version,
    coutSelection: r.selection.total, coutSelectionTexte: texteMontant(r.selection.total),
    ecartAvecDefaut: r.ecartSelection, ecartAvecDefautTexte: texteEcartCout(r.ecartSelection),
    postesSansPrix: r.selection.inconnues,
    lignes: r.selection.lignes.map((l) => ({ poste: l.description, quantite: l.quantite, unite: l.unite, prixUnitaire: l.prix, cout: l.cout })),
    options,
    avertissement: "Coûts internes estimés (prix du catalogue, quantités du métré avec pertes) : pour l'équipe seulement, jamais au client.",
  };
}
