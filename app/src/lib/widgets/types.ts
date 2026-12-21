/**
 * Widgets du CRM — CONTRAT (vague 18). Un widget = une définition (identité, accès, tailles, options) + un chargeur
 * qui rend des DONNÉES dans une des formes génériques ci-dessous. L'affichage est fait par un seul composant générique
 * (`components/widgets/rendu.tsx`) : un chargeur ne rend jamais de JSX.
 *
 * Règles pour tout chargeur :
 *  - lecture seule, par `ctx.db` (client de l'organisation) : jamais `@/lib/prisma`, jamais de SQL brut, jamais d'écriture ;
 *  - court : 1 à 3 requêtes, `select` des seuls champs utiles, `take` borné (au plus 12 lignes rendues) ;
 *  - aucune donnée bancaire sans `ctx.peutBanque` ; rien de financier si le rôle n'est pas dans `roles` du widget ;
 *  - dates et « aujourd'hui » en heure de Québec (lib/fuseau-quebec.ts) à partir de `ctx.maintenant` ;
 *  - ne lève pas pour « rien à montrer » : rend `{ genre: "vide", message }`.
 */
import type { PrismaClient, Role } from "@prisma/client";

export type TailleWidget = "petit" | "moyen" | "grand";

export type CategorieWidget = "terrain" | "ventes" | "projets" | "argent" | "marketing" | "messages" | "equipe" | "systeme" | "perso";

export type Ton = "neutre" | "bon" | "attention" | "alerte";

export interface LigneWidget {
  titre: string;
  sous?: string;
  /** Texte court à droite (heure, montant, compte). */
  valeur?: string;
  ton?: Ton;
  /** Chemin interne du CRM (commence par « / »). */
  lien?: string;
}

export type DonneesWidget =
  | { genre: "chiffre"; valeur: string; libelle: string; sous?: string; ton?: Ton; lien?: string; tendance?: { sens: "hausse" | "baisse" | "stable"; texte: string } }
  | { genre: "liste"; lignes: LigneWidget[]; lien?: string; plus?: number }
  | { genre: "progression"; valeur: number; cible: number; libelle: string; texte?: string; ton?: Ton; lien?: string }
  | { genre: "serie"; points: { etiquette: string; valeur: number }[]; libelle: string; total?: string; lien?: string }
  | { genre: "repartition"; parts: { etiquette: string; valeur: number; ton?: Ton }[]; libelle: string; lien?: string }
  | { genre: "actions"; boutons: { libelle: string; lien: string; icone?: string }[] }
  | { genre: "texte"; texte: string; sous?: string; lien?: string }
  | { genre: "vide"; message: string; lien?: string };

/** Une option réglable par l'utilisateur (formulaire généré). */
export type OptionWidget =
  | { cle: string; libelle: string; type: "nombre"; defaut: number; min?: number; max?: number }
  | { cle: string; libelle: string; type: "texte"; defaut: string; max?: number }
  | { cle: string; libelle: string; type: "choix"; defaut: string; choix: { valeur: string; libelle: string }[] }
  | { cle: string; libelle: string; type: "bascule"; defaut: boolean };

export interface CtxWidget {
  db: PrismaClient;
  organizationId: string;
  utilisateur: { id: string; role: Role; nom: string | null; resourceId: string | null };
  maintenant: Date;
  /** Vrai seulement si `accesBanqueCourant()` l'accorde. */
  peutBanque: boolean;
}

export interface DefinitionWidget {
  /** Identifiant stable « categorie.nom » en minuscules (ex. « terrain.ma-journee »). Jamais renommé une fois livré. */
  id: string;
  titre: string;
  description: string;
  categorie: CategorieWidget;
  /** Nom d'icône lucide-react (ex. « Clock »). */
  icone: string;
  /** Rôles qui peuvent l'ajouter. */
  roles: Role[];
  /** Fonction du forfait exigée (clé de lib/acces/fonctions.ts), s'il y en a une. */
  fonction?: string;
  tailles: TailleWidget[];
  options?: OptionWidget[];
  /** Durée de fraîcheur conseillée, en secondes (défaut 60). */
  fraicheurS?: number;
  charger: (ctx: CtxWidget, options: Record<string, string | number | boolean>, taille: TailleWidget) => Promise<DonneesWidget>;
}

/** Un widget posé par un utilisateur sur sa planche. */
export interface WidgetPose {
  /** Identifiant de la pose (unique dans la planche). */
  cle: string;
  widgetId: string;
  taille: TailleWidget;
  options: Record<string, string | number | boolean>;
  /** Titre personnalisé (facultatif). */
  titre?: string;
}
