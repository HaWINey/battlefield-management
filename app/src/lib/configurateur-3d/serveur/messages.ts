/**
 * Courriel et texto d'envoi du configurateur (gabarits du plan, section 3.7), éditables par organisation
 * (réglage `configurateur:gabarits`, JSON). Texte court, signé par l'organisation, AUCUN montant, un seul lien.
 */

import { reglagesOrg } from "@/lib/reglages";

export interface GabaritsMessages {
  objet: string;
  courriel: string;
  texto: string;
  relance: string;
  relanceOuverte: string;
}

export const GABARITS_DEFAUT: GabaritsMessages = {
  objet: "La maquette 3D de votre {{piece}} : choisissez vos options",
  courriel: `Bonjour {{prenom}},

Merci pour la visite. Comme promis, voici la maquette 3D de votre {{piece}}, préparée à partir des mesures prises chez vous.

C'est quoi ? Une maquette interactive de votre futur projet. Vous pouvez la regarder sous tous les angles, comparer les dispositions qu'on vous propose et essayer différentes couleurs et finis : armoires, comptoir, dosseret, poignées, plancher et murs.

Comment l'utiliser :
1. Ouvrez le lien sur votre ordinateur ou votre cellulaire. Rien à installer, aucun compte à créer.
2. Glissez pour tourner, pincez ou utilisez la molette pour zoomer. Les boutons du haut vous amènent aux vues principales.
3. Choisissez une option pour chaque partie, puis vos couleurs. Tout change en direct, alors essayez autant que vous voulez.
4. Quand ça vous plaît, appuyez sur « Envoyer mes choix ». On reçoit votre sélection et l'image de votre projet.

Voir la maquette 3D : {{lien}}

La maquette sert à visualiser l'idée : les couleurs et les proportions sont approximatives. On fait le choix final ensemble, avec les vrais échantillons en main.

Une question ? Répondez à ce courriel ou textez {{contact_nom}} au {{contact_tel}}.

Bonne exploration,
{{signature}}`,
  texto: "Bonjour {{prenom}}, c'est {{signature}} ! La maquette 3D de votre {{piece}} est prête : tournez-la, essayez les options et les couleurs, puis appuyez sur « Envoyer mes choix ». Rien à installer. {{lien}}",
  relance: "Bonjour {{prenom}}, petit rappel : votre {{piece}} en 3D vous attend. Ça prend 5 minutes pour essayer les options et nous envoyer vos préférences. {{lien}} — {{signature}}",
  relanceOuverte: "Bonjour {{prenom}}, avez-vous des questions sur les options de votre {{piece}} en 3D ? On peut les regarder ensemble au téléphone. {{lien}} — {{signature}}",
};

const CLE = "configurateur:gabarits";

export async function gabaritsMessages(): Promise<GabaritsMessages> {
  const brut = await (await reglagesOrg()).lire(CLE).catch(() => null);
  if (!brut) return GABARITS_DEFAUT;
  try {
    const j = JSON.parse(brut) as Partial<GabaritsMessages>;
    return { ...GABARITS_DEFAUT, ...Object.fromEntries(Object.entries(j).filter(([, v]) => typeof v === "string" && v.trim())) };
  } catch {
    return GABARITS_DEFAUT;
  }
}

export async function enregistrerGabaritsMessages(g: Partial<GabaritsMessages>): Promise<void> {
  const actuel = await gabaritsMessages();
  const nouveau = { ...actuel, ...Object.fromEntries(Object.entries(g).filter(([, v]) => typeof v === "string")) };
  for (const [k, v] of Object.entries(nouveau)) {
    if ((k === "courriel" || k === "texto" || k.startsWith("relance")) && !String(v).includes("{{lien}}")) throw new Error(`Le gabarit « ${k} » doit contenir {{lien}}.`);
  }
  await (await reglagesOrg()).ecrire(CLE, JSON.stringify(nouveau));
}

/** Remplace les {{variables}} ; une variable inconnue devient vide. */
export function remplir(gabarit: string, vars: Record<string, string | null | undefined>): string {
  return gabarit.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, k: string) => (vars[k] ?? "").toString()).replace(/[ \t]+\n/g, "\n").replace(/ {2,}/g, " ").trim();
}

/** Prénom d'un nom complet (« Annie Exemple » → « Annie »). */
export function prenomDe(nom: string | null | undefined): string {
  const n = (nom ?? "").trim();
  if (!n) return "";
  return n.split(/\s+/)[0];
}

/** « cuisine », « salle de bain »… d'après le titre de la scène (repli : « projet »). */
export function pieceDe(titre: string): string {
  const t = titre.toLowerCase();
  for (const p of ["salle de bain", "cuisine", "salle de lavage", "sous-sol", "salon", "chambre", "entrée", "bureau"]) if (t.includes(p)) return p;
  return "projet";
}
