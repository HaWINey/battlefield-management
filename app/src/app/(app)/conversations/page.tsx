import { redirect } from "next/navigation";

/** L4-06 : la liste des conversations est devenue la boîte « À répondre » (redirection aussi dans next.config.mjs). */
export default function ConversationsPage() {
  redirect("/messages");
}
