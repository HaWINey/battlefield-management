import { prisma } from "@/lib/prisma";

/** Pages retirées de son menu par l'utilisateur (Réglages → Pages du menu). */
export async function pagesMasqueesDe(userId: string): Promise<string[]> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { pagesMasquees: true } });
  return u?.pagesMasquees ?? [];
}
