import { redirect } from "next/navigation";
import { estOperateurSession, requireRole } from "@/lib/session";
import { TerminalClient } from "./terminal-client";

export const dynamic = "force-dynamic";

export default async function TerminalPage() {
  const moi = await requireRole("SUPERADMIN");
  if (!estOperateurSession(moi)) redirect("/dashboard"); // outil branché sur les comptes de Exemple
  // Le terminal prend TOUTE la place : on annule les marges du contenu (main : p-4 / md:p-6, pb-24
  // sur mobile pour la barre du bas) et on occupe la hauteur de l'écran, moins l'en-tête mobile
  // (4 rem) et la barre de navigation du bas (≈ 5 rem) sur téléphone.
  return (
    <div className="-mx-4 -mt-4 flex h-[calc(100dvh-9.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-col p-1 md:-m-6 md:h-dvh md:p-2">
      <h1 className="sr-only">Terminal — Claude Code sur le serveur, dans le dossier du CRM (session persistante)</h1>
      <div className="min-h-0 flex-1">
        <TerminalClient />
      </div>
    </div>
  );
}
