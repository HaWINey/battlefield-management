import type { Metadata } from "next";
import { requireUser } from "@/lib/session";
import { ChatApp } from "./chat-app";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Chat" };

/** Chat d'équipe (canaux + messages privés), tous les rôles. Données et contrôles : /api/chat/*. */
export default async function ChatPage({ searchParams }: { searchParams?: { c?: string; fil?: string } }) {
  await requireUser();
  return (
    <div className="-mx-4 -mt-4 flex h-[calc(100dvh-9.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-col p-1 md:-m-6 md:h-dvh md:p-2">
      <ChatApp initialC={searchParams?.c ?? null} initialFil={searchParams?.fil ?? null} />
    </div>
  );
}
