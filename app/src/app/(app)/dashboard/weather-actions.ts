"use server";

import { action } from "@/server/action";
import { revalidatePath } from "next/cache";
import { setWeatherLocationByName } from "@/lib/weather";

/** Change le lieu de la météo (saisi dans le tableau de bord). */
export const updateWeatherLocation = action({ nom: "dashboard.weather.updateWeatherLocation", roles: "connecte" }, () => async (_user, formData: FormData): Promise<{ ok: boolean; error?: string }> => {
  const name = String(formData.get("place") ?? "").trim();
  if (!name) return { ok: false, error: "Nom de lieu vide" };
  try {
    await setWeatherLocationByName(name);
    revalidatePath("/dashboard");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});
