/**
 * Mise en forme d'un lead scanné (pur, sans dépendance) : description lisible
 * pour la fiche + données structurées pour qualificationData.
 */

export interface LeadScanDetails {
  telephone2?: string | null;
  projet?: string | null;
  description?: string | null;
  budget?: string | null;
  echeancier?: string | null;
  typePropriete?: string | null;
  statutClient?: string | null;
  disponibilite?: string | null;
  plateforme?: string | null;
  referenceExterne?: string | null;
  coutLead?: number | null;
  autres?: { label: string; valeur: string }[];
}

const t = (v?: string | null) => (v ?? "").trim();

const cad = (n: number) =>
  `${n.toLocaleString("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;

/** Description complète affichée sur la fiche du lead (null si rien). */
export function composerDescriptionLead(d: LeadScanDetails): string | null {
  const lignes: string[] = [];
  const projet = t(d.projet);
  const desc = t(d.description);
  if (projet && !desc.toLowerCase().includes(projet.toLowerCase())) lignes.push(projet);
  if (desc) lignes.push(desc);

  const infos: [string, string][] = [
    ["Budget du client", t(d.budget)],
    ["Échéancier", t(d.echeancier)],
    ["Propriété", [t(d.typePropriete), t(d.statutClient)].filter(Boolean).join(" · ")],
    ["Meilleur moment pour appeler", t(d.disponibilite)],
    ["Téléphone 2", t(d.telephone2)],
  ];
  for (const a of d.autres ?? []) infos.push([t(a.label), t(a.valeur)]);
  const blocInfos = infos.filter(([l, v]) => l && v).map(([l, v]) => `${l} : ${v}`);
  if (blocInfos.length) lignes.push("", ...blocInfos);

  const prov = [
    t(d.plateforme),
    t(d.referenceExterne) ? `réf. ${t(d.referenceExterne)}` : "",
    d.coutLead != null && d.coutLead > 0 ? `coût du lead ${cad(d.coutLead)}` : "",
  ].filter(Boolean);
  if (prov.length) lignes.push("", `Provenance : ${prov.join(" · ")}`);

  const out = lignes.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return out ? out.slice(0, 5000) : null;
}

/**
 * Données structurées — mêmes clés que celles qu'Jean collecte (lead-ai.ts /
 * premier-message.ts : budget_approximatif, echeancier, type_propriete, details)
 * pour qu'elle ne les redemande pas. Champs vides omis.
 */
export function qualificationDepuisScan(d: LeadScanDetails): Record<string, unknown> {
  const out: Record<string, unknown> = { origine: "scan_ia" };
  const put = (k: string, v: unknown) => {
    if (v == null) return;
    if (typeof v === "string" && !v.trim()) return;
    if (Array.isArray(v) && v.length === 0) return;
    out[k] = typeof v === "string" ? v.trim() : v;
  };
  put("type_projet", d.projet);
  put("budget_approximatif", d.budget);
  put("details", d.description);
  put("echeancier", d.echeancier);
  put("type_propriete", d.typePropriete);
  put("statut_client", d.statutClient);
  put("disponibilite", d.disponibilite);
  put("telephone2", d.telephone2);
  put("plateforme", d.plateforme);
  put("reference_externe", d.referenceExterne);
  put("cout_lead", d.coutLead != null && d.coutLead > 0 ? d.coutLead : null);
  put("autres", (d.autres ?? []).filter((a) => t(a.label) && t(a.valeur)));
  return out;
}
