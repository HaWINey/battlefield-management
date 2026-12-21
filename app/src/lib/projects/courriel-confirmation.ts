/**
 * Module 16 (R17–R19) — courriel de confirmation envoyé au client qui vient de signer, et texto d'accompagnement.
 * Code PUR : ce que l'aperçu montre est EXACTEMENT ce qui part. Gabarit « confirmation_signature » : seul courriel
 * (avec facture et reçu) autorisé à contenir des montants (lib/courriel/transactionnels.ts). Jamais d'heures, de
 * coûts internes ni de noms de fournisseurs : le déroulement ne reprend que les libellés montrés au client.
 */
import type { Identite } from "@/lib/organisation/identite";
import { telephoneSoumission } from "@/lib/soumission-identite";
import { paletteSoumission } from "@/lib/marque/marque";
import { textoSansMontant } from "@/lib/courriel/transactionnels";

export const GABARIT_CONFIRMATION = "confirmation_signature" as const;

export interface GabaritConfirmation {
  sujet?: string;
  intro?: string;
  /** « Ce que vous devez préparer », par type de soumission. */
  preparer?: Record<string, string[] | undefined>;
  fin?: string;
}

export const GABARIT_DEFAUT: Required<GabaritConfirmation> = {
  sujet: "Merci {prenom} ! Votre projet est confirmé — {entreprise}",
  intro: "Merci de votre confiance ! Nous avons bien reçu votre signature pour {projet} (soumission {numero}). Voici tout ce qu'il faut savoir pour la suite.",
  preparer: {
    RENOVATION_INTERIEURE: [
      "Dégager la pièce : meubles, objets fragiles et effets personnels.",
      "Prévoir un accès pour l'équipe et un endroit où déposer les matériaux.",
      "Garder les animaux et les enfants à l'écart de la zone des travaux.",
      "Nous indiquer où se trouvent l'entrée d'eau et le panneau électrique.",
    ],
    EXTERIEUR: [
      "Dégager la zone des travaux : meubles de jardin, jouets, véhicules.",
      "Laisser un accès libre pour la machinerie et les livraisons.",
      "Garder les animaux à l'intérieur pendant les travaux.",
      "Nous signaler tout ce qui est enfoui sur le terrain (arrosage, fils, drain).",
    ],
  },
  fin: "Au plaisir de réaliser votre projet,",
};

export function lireGabaritConfirmation(v: unknown): GabaritConfirmation {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const o = v as Record<string, unknown>;
  const t = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim().slice(0, 2000) : undefined);
  const preparer: Record<string, string[]> = {};
  if (o.preparer && typeof o.preparer === "object") for (const [k, l] of Object.entries(o.preparer as Record<string, unknown>)) {
    if (Array.isArray(l)) preparer[k] = l.filter((x): x is string => typeof x === "string" && !!x.trim()).map((x) => x.trim().slice(0, 300)).slice(0, 12);
  }
  return { sujet: t(o.sujet), intro: t(o.intro), fin: t(o.fin), ...(Object.keys(preparer).length ? { preparer } : {}) };
}

export interface DonneesConfirmation {
  prenom: string;
  nomProjet: string;
  numero: string;
  typeSoumission: string | null;
  /** Titres des options signées. */
  options: string[];
  sousTotal: number;
  tps: number;
  tvq: number;
  total: number;
  /** Dépôt : montant exact de la soumission signée et date limite (AAAA-MM-JJ). null = aucun dépôt. */
  depot: { montant: number; dateLimite: string } | null;
  paiement: { interacCourriel: string | null; interacQuestion: string | null; interacReponse: string | null; chequeOrdre: string; adresse: string | null; lienPaiement?: string | null };
  dateDebut: string | null;
  dateDebutStatut: "A_CONFIRMER" | "CONFIRMEE";
  dureeJoursOuvrables: number | null;
  dateFin: string | null;
  /** Étapes visibles au client, dans l'ordre. */
  deroulement: string[];
  lienSoumission: string;
  /** Page de suivi du client (étape, dates, photos). null = pas de lien (aperçu avant la création du projet). */
  lienSuivi?: string | null;
  /** Copie signée jointe au courriel. */
  pieceJointe: boolean;
}

const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const argent = (n: number) => new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD" }).format(n);
/** « mardi 1er décembre 2026 » (jour AAAA-MM-JJ, sans fuseau). */
export const dateLongue = (j: string) =>
  new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).replace(/^(\S+) 1 /, "$1 1er ");
const remplir = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? v[k] : m));

export function courrielConfirmation(identite: Identite, d: DonneesConfirmation, gabarit: GabaritConfirmation = {}): { sujet: string; html: string } {
  const vars = { prenom: d.prenom, projet: d.nomProjet, numero: d.numero, entreprise: identite.nom };
  const g = { ...GABARIT_DEFAUT, ...Object.fromEntries(Object.entries(gabarit).filter(([, v]) => v !== undefined)) } as Required<GabaritConfirmation>;
  const tel = echapper(telephoneSoumission(identite));
  const couleur = paletteSoumission(identite.marque).rose;
  const titre = (t: string) => `<h3 style="margin:22px 0 6px;font-size:16px;color:${couleur}">${t}</h3>`;
  const ligne = (a: string, b: string, gras = false) => `<tr><td style="padding:3px 16px 3px 0">${a}</td><td style="padding:3px 0;text-align:right;white-space:nowrap${gras ? ";font-weight:700" : ""}">${b}</td></tr>`;

  const parties: string[] = [];
  parties.push(`<p>Bonjour ${echapper(d.prenom)},</p><p>${echapper(remplir(g.intro, vars))}</p>`);

  parties.push(
    titre("Votre projet") +
      (d.options.length ? `<ul style="margin:4px 0 8px;padding-left:20px">${d.options.map((o) => `<li>${echapper(o)}</li>`).join("")}</ul>` : "") +
      `<table style="border-collapse:collapse;font-size:14px">${ligne("Total avant taxes", argent(d.sousTotal))}${ligne("TPS", argent(d.tps))}${ligne("TVQ", argent(d.tvq))}${ligne("Total", argent(d.total), true)}</table>`,
  );

  if (d.depot) {
    const p = d.paiement;
    const facons: string[] = [];
    if (p.lienPaiement) facons.push(`<li><strong>En ligne</strong> : <a href="${echapper(p.lienPaiement)}">payer le dépôt</a>.</li>`);
    if (p.interacCourriel) {
      facons.push(
        `<li><strong>Virement Interac</strong> à <strong>${echapper(p.interacCourriel)}</strong>` +
          (p.interacQuestion && p.interacReponse ? ` — question : « ${echapper(p.interacQuestion)} », réponse : « ${echapper(p.interacReponse)} »` : "") +
          `. Indiquez « ${echapper(d.numero)} » dans le message.</li>`,
      );
    }
    facons.push(`<li><strong>Chèque</strong> à l'ordre de ${echapper(p.chequeOrdre)}${p.adresse ? `, ${echapper(p.adresse)}` : ""}.</li>`);
    parties.push(
      titre("Dépôt") +
        `<p style="margin:4px 0">Montant du dépôt : <strong>${argent(d.depot.montant)}</strong>, à verser d'ici le <strong>${dateLongue(d.depot.dateLimite)}</strong>.</p>` +
        `<p style="margin:10px 0 4px"><strong>Comment payer</strong></p><ul style="margin:4px 0;padding-left:20px">${facons.join("")}</ul>`,
    );
  }

  if (d.dateDebut) {
    const duree = d.dureeJoursOuvrables ? `Durée prévue : ${d.dureeJoursOuvrables} jour${d.dureeJoursOuvrables > 1 ? "s" : ""} ouvrable${d.dureeJoursOuvrables > 1 ? "s" : ""}${d.dateFin ? `, fin estimée le ${dateLongue(d.dateFin)}` : ""}.` : "";
    parties.push(
      titre("Date de début prévue") +
        `<p style="margin:4px 0"><strong>${dateLongue(d.dateDebut)}</strong>${d.dateDebutStatut === "A_CONFIRMER" ? " — à confirmer : nous vous appelons d'ici 48 h." : "."}</p>` +
        (duree ? `<p style="margin:4px 0">${duree}</p>` : ""),
    );
  } else {
    parties.push(titre("Date de début") + `<p style="margin:4px 0">Nous vous appelons d'ici 48 h pour fixer la date de début avec vous.</p>`);
  }

  const etapes = d.deroulement.filter((e, i, l) => e.trim() && e !== l[i - 1]);
  if (etapes.length) parties.push(titre("Déroulement") + `<ol style="margin:4px 0;padding-left:22px">${etapes.map((e) => `<li>${echapper(e)}</li>`).join("")}</ol>`);

  const preparer = g.preparer[d.typeSoumission ?? "EXTERIEUR"] ?? GABARIT_DEFAUT.preparer[d.typeSoumission ?? "EXTERIEUR"] ?? [];
  if (preparer.length) parties.push(titre("Ce que vous devez préparer") + `<ul style="margin:4px 0;padding-left:20px">${preparer.map((e) => `<li>${echapper(e)}</li>`).join("")}</ul>`);

  parties.push(
    titre("Votre soumission signée") +
      `<p style="margin:4px 0">${d.pieceJointe ? "Votre copie signée est jointe à ce courriel. Vous pouvez aussi la consulter" : "Vous pouvez la consulter"} en tout temps sur <a href="${echapper(d.lienSoumission)}">la page de votre soumission</a>.</p>`,
  );
  if (d.lienSuivi) parties.push(titre("Suivre vos travaux") + `<p style="margin:4px 0">Suivez l'avancement de vos travaux (étape, dates, photos, ce qu'il faut préparer) sur <a href="${echapper(d.lienSuivi)}">votre page de suivi</a>.</p>`);

  const pied = [echapper(identite.nom), tel, identite.courriel && echapper(identite.courriel), identite.site && echapper(identite.site)].filter(Boolean).join(" · ");
  parties.push(
    `<p style="margin-top:22px">Pour toute question, répondez simplement à ce courriel ou appelez-nous au ${tel}.</p>` +
      `<p>${echapper(remplir(g.fin, vars))}<br/>${echapper(identite.signature)}<br/><span style="font-size:12px;color:#6b7280">${pied}</span></p>`,
  );

  return {
    sujet: remplir(g.sujet, vars),
    html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2937;max-width:620px">${parties.join("")}</div>`,
  };
}

/** R19 — texto d'accompagnement : AUCUN montant (vérifié). */
export function textoConfirmation(identite: Pick<Identite, "signature">, prenom: string): string {
  return textoSansMontant(`Merci ${prenom} ! Votre projet est confirmé. Tous les détails, dont le dépôt et la date prévue, sont dans votre courriel. — ${identite.signature}`);
}
