/** Cookie de la barre latérale du CRM : « reduite » = icônes seules (bureau). */
export const COOKIE_BARRE = "crm-barre";

export function memoriserBarre(reduite: boolean): void {
  document.cookie = `${COOKIE_BARRE}=${reduite ? "reduite" : "ouverte"}; path=/; max-age=31536000; samesite=lax`;
}
