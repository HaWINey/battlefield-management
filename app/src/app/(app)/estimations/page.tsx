import { redirect } from "next/navigation";

/** La liste des estimations vit dans la section Clients (onglet Estimations) depuis le 2026-11-21. */
export default function EstimationsPage() {
  redirect("/clients?tab=estimations");
}
