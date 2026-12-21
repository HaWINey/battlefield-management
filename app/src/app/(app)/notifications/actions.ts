"use server";

/** Cloche des notifications (2026-12-13) : chacun lit et règle les SIENNES (lib/notifications/cloche.ts). */
import { action } from "@/server/action";
import { marquerLues, mesNotifications, reglerTypesCoupes, typesCoupes, type NotifLue } from "@/lib/notifications/cloche";

export const lireNotifications = action({ nom: "notifications.lire", roles: "connecte" }, () => async (user): Promise<{ ok: true; nonLues: number; liste: NotifLue[]; coupes: string[] }> => {
  const [n, coupes] = await Promise.all([mesNotifications(user.id), typesCoupes(user.id)]);
  return { ok: true, ...n, coupes };
});

export const marquerNotificationsLues = action({ nom: "notifications.marquerLues", roles: "connecte" }, () => async (user, ids?: string[]): Promise<{ ok: true; n: number }> => {
  const propres = Array.isArray(ids) ? ids.filter((x) => typeof x === "string").slice(0, 200) : undefined;
  return { ok: true, n: await marquerLues(user.id, propres) };
});

export const reglerNotifications = action({ nom: "notifications.regler", roles: "connecte" }, () => async (user, coupes: string[]): Promise<{ ok: true; coupes: string[] }> => {
  return { ok: true, coupes: await reglerTypesCoupes(user.id, Array.isArray(coupes) ? coupes : []) };
});
