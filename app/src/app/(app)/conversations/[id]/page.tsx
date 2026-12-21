import { redirect } from "next/navigation";

/**
 * L4-06 : une conversation s'ouvre sur la fiche du lead (même fil, même boîte de réponse ; redirection aussi dans
 * next.config.mjs). La boîte de réponse (conversation-box.tsx) reste ici : la fiche du lead et /messages l'importent.
 */
export default function ConversationDetailPage({ params }: { params: { id: string } }) {
  redirect(`/leads/${encodeURIComponent(params.id)}`);
}
