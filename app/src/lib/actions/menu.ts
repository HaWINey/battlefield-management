"use server";

import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { prisma } from "@/lib/prisma";
import { nettoyerPagesMasquees } from "@/lib/nav";

/** Réglages → Pages du menu : liens retirés de la barre latérale de l'utilisateur lui-même (aucun accès retiré). */
export const enregistrerPagesMasquees = action({ nom: "menu.enregistrerPagesMasquees", roles: "connecte" }, () => async (user, liens: string[]): Promise<{ ok: boolean; error?: string }> => {
  const pagesMasquees = nettoyerPagesMasquees(user.role, Array.isArray(liens) ? liens : []);
  await prisma.user.update({ where: { id: user.id }, data: { pagesMasquees } });
  revalidatePath("/", "layout");
  return { ok: true };
});
