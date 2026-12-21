import { redirect } from "next/navigation";

/** Ancienne adresse : le chatbot est un onglet de « Publier & chatbot ». */
export default function ChatbotPage() {
  redirect("/publier?vue=chatbot");
}
