/**
 * Intégrations par entreprise (lot I0) — description PURE des services et de leurs champs (aucune dépendance
 * serveur : utilisable par la page, les actions et les tests). Le stockage chiffré est dans ./coffre.ts.
 *
 * `secret` = jamais réaffiché : l'écran ne montre qu'un aperçu masqué (4 derniers caractères, apercuMasque).
 * Meta et Google Ads : ACCÈS PARTENAIRE (lots I3 / I4) — aucune clé saisie : l'entreprise donne accès à la plateforme
 * puis demande la liaison de ses numéros (./liaisons-pub.ts), approuvée par l'opératrice.
 */

export type NomService = "postiz" | "chatbotx" | "twilio" | "meta" | "google_ads";

export interface ChampIntegration {
  cle: string;
  libelle: string;
  secret: boolean;
  requis: boolean;
  aide?: string;
  type?: "url" | "tel" | "text";
}

export interface ServiceIntegration {
  nom: NomService;
  titre: string;
  description: string;
  /** Vide = pas de saisie de clés (Meta / Google Ads : accès partenaire, carte à part). */
  champs: ChampIntegration[];
}

export const SERVICES: ServiceIntegration[] = [
  {
    nom: "postiz",
    titre: "Postiz (réseaux sociaux)",
    description: "Publier et planifier sur Facebook, Instagram, TikTok et LinkedIn.",
    champs: [
      { cle: "apiUrl", libelle: "URL de l'API publique", secret: false, requis: true, type: "url", aide: "ex. https://postiz.exemple.com/api/public/v1" },
      { cle: "apiKey", libelle: "Clé d'API", secret: true, requis: true },
      { cle: "publicUrl", libelle: "URL de l'application (facultatif)", secret: false, requis: false, type: "url" },
    ],
  },
  {
    nom: "chatbotx",
    titre: "ChatbotX (Messenger, Instagram)",
    description: "Réponses automatiques et boîte de réception des messages privés.",
    champs: [
      { cle: "apiUrl", libelle: "URL de l'API", secret: false, requis: true, type: "url", aide: "ex. https://chat.exemple.com/api" },
      { cle: "apiKey", libelle: "Jeton d'API", secret: true, requis: true },
      { cle: "publicUrl", libelle: "URL de l'application (facultatif)", secret: false, requis: false, type: "url" },
    ],
  },
  {
    nom: "twilio",
    titre: "Twilio (textos)",
    description: "Envoi des textos aux leads et aux clients depuis votre numéro.",
    champs: [
      { cle: "sid", libelle: "Account SID", secret: true, requis: true },
      { cle: "token", libelle: "Jeton d'authentification (Auth Token)", secret: true, requis: true },
      { cle: "from", libelle: "Numéro d'envoi", secret: false, requis: true, type: "tel", aide: "format +15815551234" },
    ],
  },
  {
    nom: "meta",
    titre: "Meta (publicités, page, Lead Ads)",
    description: "Vos campagnes Facebook / Instagram dans Marketing & analyse, et les leads de vos formulaires Lead Ads dans le CRM.",
    champs: [],
  },
  {
    nom: "google_ads",
    titre: "Google Ads",
    description: "Vos campagnes Google Ads (dépense, clics, conversions) dans Marketing & analyse.",
    champs: [],
  },
];

export const serviceDe = (nom: string): ServiceIntegration | undefined => SERVICES.find((s) => s.nom === nom);

/** Services dont la configuration se saisit à la main (les autres : accès partenaire, liaisons-pub.ts). */
export const SERVICES_SAISIS = SERVICES.filter((s) => s.champs.length > 0).map((s) => s.nom);

/**
 * Aperçu masqué d'un secret : « ••••1234 » (4 derniers caractères). Secret de moins de 8 caractères :
 * rien n'est montré (4 caractères en révéleraient une trop grande part). Vide → « ».
 */
export function apercuMasque(valeur: string | null | undefined): string {
  const v = (valeur ?? "").trim();
  if (!v) return "";
  if (v.length < 8) return "••••";
  return `••••${v.slice(-4)}`;
}

/** Aperçu de chaque champ rempli : secret masqué, autre champ en clair. */
export function apercuConfig(nom: NomService, config: Record<string, unknown>): Record<string, string> {
  const s = serviceDe(nom);
  const out: Record<string, string> = {};
  for (const c of s?.champs ?? []) {
    const v = typeof config[c.cle] === "string" ? (config[c.cle] as string) : "";
    if (v) out[c.cle] = c.secret ? apercuMasque(v) : v;
  }
  return out;
}

/**
 * Nouvelle configuration à partir du formulaire : champ secret laissé vide = valeur actuelle gardée.
 * Renvoie l'erreur à montrer (champ requis manquant) ou la configuration.
 */
export function fusionnerSaisie(
  nom: NomService,
  saisie: Record<string, string>,
  actuelle: Record<string, unknown> | null,
): { ok: true; config: Record<string, string> } | { ok: false; error: string } {
  const s = serviceDe(nom);
  if (!s || s.champs.length === 0) return { ok: false, error: "Ce service se lie par accès partenaire (aucune clé à saisir)." };
  const config: Record<string, string> = {};
  for (const c of s.champs) {
    let v = (saisie[c.cle] ?? "").trim();
    if (!v && c.secret && typeof actuelle?.[c.cle] === "string") v = actuelle[c.cle] as string;
    if (!v && c.requis) return { ok: false, error: `Champ requis : ${c.libelle}.` };
    if (v.length > 2000) return { ok: false, error: `Valeur trop longue : ${c.libelle}.` };
    if (v) config[c.cle] = v;
  }
  if (nom === "twilio" && config.from && !/^\+\d{8,15}$/.test(config.from.replace(/[\s().-]/g, ""))) {
    return { ok: false, error: "Numéro d'envoi : format international, ex. +15815551234." };
  }
  if (nom === "twilio" && config.from) config.from = config.from.replace(/[\s().-]/g, "");
  return { ok: true, config };
}
