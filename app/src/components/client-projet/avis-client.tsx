import { requireUser } from "@/lib/session";
import { can } from "@/lib/securite/permissions";
import { projetVisible } from "@/lib/securite/acces-projet";
import { photosPourAvis, publicAvisUrl } from "@/lib/projects/avis";
import { AvisClientPanneau } from "./avis-client-panneau";

/**
 * Fiche d'un projet : demande d'avis au client avec ses photos avant / après. On choisit les photos, le client reçoit
 * une page où il les enregistre et laisse son avis Google. Composant serveur ; se cache si l'utilisateur n'écrit pas
 * dans les projets ou ne voit pas celui-ci.
 */
export async function AvisClient({ projectId, aContact }: { projectId: string; aContact: boolean }) {
  const user = await requireUser();
  if (!can(user, "ecrire", "projets") || !(await projetVisible(user, projectId))) return null;
  const photos = await photosPourAvis(projectId);
  return <AvisClientPanneau projectId={projectId} photos={photos} lien={publicAvisUrl(projectId)} aContact={aContact} googleConfigure={!!process.env.GOOGLE_REVIEW_URL} peutEnvoyer={user.role === "SUPERADMIN" || user.role === "ADMIN" || user.role === "OFFICE"} />;
}
