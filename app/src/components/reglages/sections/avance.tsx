import { redirect } from "next/navigation";
import { estOperateurSession, requireRole } from "@/lib/session";
import { TerminalClient } from "@/app/(app)/terminal/terminal-client";
import { GardeEchap } from "@/app/(app)/terminal/garde-echap";

// Avancé : le Terminal (même garde que l'ancienne /terminal, redirigée ici), dans un cadre à hauteur fixe qui tient dans
// la fenêtre (en-tête 3,5 rem + bande d'onglets sur téléphone) et en pleine page. Échap reste au terminal (GardeEchap).
export default async function SectionAvance() {
  const moi = await requireRole("SUPERADMIN");
  if (!estOperateurSession(moi)) redirect("/dashboard"); // outil branché sur les comptes de Exemple
  return (
    <div className="flex h-[calc(100dvh-11rem)] min-h-[22rem] flex-col md:h-[calc(90dvh-8rem)]">
      <h2 className="sr-only">Terminal — Claude Code sur le serveur, dans le dossier du CRM (session persistante)</h2>
      <GardeEchap className="min-h-0 flex-1">
        <TerminalClient />
      </GardeEchap>
    </div>
  );
}
