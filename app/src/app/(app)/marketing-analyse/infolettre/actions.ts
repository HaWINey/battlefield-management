"use server";
import { exigerFonctionActive } from "@/lib/acces/droits";
import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/session";
import { bloquer, debloquer, envoyerTest, mettreEnPause, preparerMaintenant } from "@/lib/infolettre/etat";

type Resultat = { ok: boolean; error?: string };
const CHEMIN = "/marketing-analyse/infolettre";

async function apres<T extends Resultat>(r: Promise<T>): Promise<T> {
  const res = await r;
  revalidatePath(CHEMIN);
  revalidatePath("/marketing-analyse");
  return res;
}

export async function actionBloquer(id: string): Promise<Resultat> {
  await exigerFonctionActive("infolettre"); // module 13 R6 (fonction incluse, côté serveur)
  const u = await requireRole("ADMIN", "OFFICE");
  return apres(bloquer(id, `bloquée par ${u.name ?? "L'admin"} depuis le CRM`));
}

export async function actionDebloquer(id: string): Promise<Resultat> {
  await exigerFonctionActive("infolettre"); // module 13 R6 (fonction incluse, côté serveur)
  await requireRole("ADMIN", "OFFICE");
  return apres(debloquer(id));
}

export async function actionPause(pause: boolean): Promise<Resultat> {
  await exigerFonctionActive("infolettre"); // module 13 R6 (fonction incluse, côté serveur)
  await requireRole("ADMIN", "OFFICE");
  await mettreEnPause(pause);
  revalidatePath(CHEMIN);
  revalidatePath("/marketing-analyse");
  return { ok: true };
}

export async function actionPreparer(): Promise<Resultat> {
  await exigerFonctionActive("infolettre"); // module 13 R6 (fonction incluse, côté serveur)
  await requireRole("ADMIN", "OFFICE");
  return apres(preparerMaintenant());
}

export async function actionTest(id: string): Promise<Resultat> {
  await exigerFonctionActive("infolettre"); // module 13 R6 (fonction incluse, côté serveur)
  const u = await requireRole("ADMIN", "OFFICE");
  const to = process.env.NOTIFY_ADMIN_EMAIL || u.email;
  if (!to) return { ok: false, error: "Aucune adresse pour le test (NOTIFY_ADMIN_EMAIL ou courriel du compte)." };
  return envoyerTest(id, to);
}
