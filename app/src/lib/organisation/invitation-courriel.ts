/**
 * Courriels d'invitation du propriétaire d'une nouvelle entreprise (module 13 R13, T13.5). Gabarits PURS (testés) :
 * au nom de la PLATEFORME « Battlefield », JAMAIS de l'organisation opératrice (R23 : aucune mention de Exemple
 * Construction ni de son identité), aucun prix ; le lien d'invitation est toujours inclus.
 */
export const NOM_PLATEFORME = "Battlefield";
export const EXPEDITEUR_PLATEFORME = "Battlefield";

export interface Courriel {
  subject: string;
  text: string;
  html: string;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Nouveau compte : lien à usage unique pour choisir son mot de passe. */
export function courrielInvitation(e: { nom: string; organisation: string; lien: string; heures: number; urlConnexion: string }): Courriel {
  return {
    subject: `${NOM_PLATEFORME} — invitation : votre espace « ${e.organisation} »`,
    text:
      `Bonjour ${e.nom},\n\n` +
      `Votre espace « ${e.organisation} » est prêt sur ${NOM_PLATEFORME}. Vous en êtes l'administrateur.\n\n` +
      `Choisissez votre mot de passe ici (lien valide ${e.heures} h, une seule fois) :\n${e.lien}\n\n` +
      `Ensuite, connectez-vous avec ce courriel sur ${e.urlConnexion}. À la première connexion, vous activerez ` +
      `la vérification en deux étapes (application d'authentification sur votre téléphone).\n\n` +
      `Vous n'attendiez pas ce courriel ? Ignorez-le : sans mot de passe choisi, le compte reste inutilisable.\n\n` +
      `— ${NOM_PLATEFORME}`,
    html:
      `<p>Bonjour ${esc(e.nom)},</p>` +
      `<p>Votre espace « ${esc(e.organisation)} » est prêt sur ${NOM_PLATEFORME}. Vous en êtes l'administrateur.</p>` +
      `<p><a href="${esc(e.lien)}">Choisir mon mot de passe</a> (lien valide ${e.heures} h, une seule fois).</p>` +
      `<p>Ensuite, connectez-vous avec ce courriel sur <a href="${esc(e.urlConnexion)}">${esc(e.urlConnexion)}</a>. À la première connexion, ` +
      `vous activerez la vérification en deux étapes (application d'authentification sur votre téléphone).</p>` +
      `<p style="color:#888">Vous n'attendiez pas ce courriel ? Ignorez-le : sans mot de passe choisi, le compte reste inutilisable.</p>` +
      `<p style="color:#888">— ${NOM_PLATEFORME}</p>`,
  };
}

/** Compte existant : simple avis (aucun lien d'activation). */
export function courrielAvis(e: { nom: string; organisation: string; urlConnexion: string }): Courriel {
  return {
    subject: `${NOM_PLATEFORME} — vous administrez maintenant « ${e.organisation} »`,
    text:
      `Bonjour ${e.nom},\n\n` +
      `Votre compte ${NOM_PLATEFORME} administre maintenant l'espace « ${e.organisation} ».\n\n` +
      `Connectez-vous comme d'habitude sur ${e.urlConnexion}, puis choisissez l'entreprise dans le sélecteur d'organisation.\n\n` +
      `— ${NOM_PLATEFORME}`,
    html:
      `<p>Bonjour ${esc(e.nom)},</p>` +
      `<p>Votre compte ${NOM_PLATEFORME} administre maintenant l'espace « ${esc(e.organisation)} ».</p>` +
      `<p>Connectez-vous comme d'habitude sur <a href="${esc(e.urlConnexion)}">${esc(e.urlConnexion)}</a>, puis choisissez l'entreprise dans le sélecteur d'organisation.</p>` +
      `<p style="color:#888">— ${NOM_PLATEFORME}</p>`,
  };
}

/**
 * Employé invité par le propriétaire (assistant de démarrage, R14) : lien à usage unique pour choisir son mot de passe.
 * `compteExistant` (même gabarit, décision du 2026-12-19) : la personne a déjà un compte ; le lien sert à ACCEPTER
 * l'invitation, connectée à son compte, sans changer de mot de passe.
 */
export function courrielInvitationEmploye(e: { nom: string; organisation: string; invitePar: string; lien: string; heures: number; urlConnexion: string; compteExistant?: boolean }): Courriel {
  const par = e.invitePar ? ` à l'invitation de ${e.invitePar}` : "";
  const action = e.compteExistant
    ? { texte: "Acceptez l'invitation ici, connecté à votre compte habituel", bouton: "Accepter l'invitation", ensuite: "Ensuite, choisissez l'entreprise dans le sélecteur d'organisation", ignorer: "sans acceptation, vous ne rejoignez pas cet espace" }
    : { texte: "Choisissez votre mot de passe ici", bouton: "Choisir mon mot de passe", ensuite: "Ensuite, connectez-vous avec ce courriel sur", ignorer: "sans mot de passe choisi, le compte reste inutilisable" };
  const ensuiteTexte = e.compteExistant ? `${action.ensuite} sur ${e.urlConnexion}.` : `${action.ensuite} ${e.urlConnexion}.`;
  const ensuiteHtml = e.compteExistant
    ? `${action.ensuite} sur <a href="${esc(e.urlConnexion)}">${esc(e.urlConnexion)}</a>.`
    : `${action.ensuite} <a href="${esc(e.urlConnexion)}">${esc(e.urlConnexion)}</a>.`;
  return {
    subject: `${NOM_PLATEFORME} — invitation : rejoindre « ${e.organisation} »`,
    text:
      `Bonjour ${e.nom},\n\n` +
      `Vous êtes invité à rejoindre l'espace « ${e.organisation} » sur ${NOM_PLATEFORME}${par}.\n\n` +
      `${action.texte} (lien valide ${e.heures} h, une seule fois) :\n${e.lien}\n\n` +
      `${ensuiteTexte}\n\n` +
      `Vous n'attendiez pas ce courriel ? Ignorez-le : ${action.ignorer}.\n\n` +
      `— ${NOM_PLATEFORME}`,
    html:
      `<p>Bonjour ${esc(e.nom)},</p>` +
      `<p>Vous êtes invité à rejoindre l'espace « ${esc(e.organisation)} » sur ${NOM_PLATEFORME}${esc(par)}.</p>` +
      `<p><a href="${esc(e.lien)}">${action.bouton}</a> (lien valide ${e.heures} h, une seule fois).</p>` +
      `<p>${ensuiteHtml}</p>` +
      `<p style="color:#888">Vous n'attendiez pas ce courriel ? Ignorez-le : ${action.ignorer}.</p>` +
      `<p style="color:#888">— ${NOM_PLATEFORME}</p>`,
  };
}
