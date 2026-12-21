"use client";

// Onglet Conversation de la fiche lead : les onglets du haut choisissent le fil affiché ET le canal d'envoi.
// Une seule boîte en bas : texto ou courriel ici ; Messenger et Instagram ont la leur dans leur fil.
import { useState, type ReactNode } from "react";
import { Tabs } from "@/components/ui/tabs";
import { ConversationBox } from "../../conversations/[id]/conversation-box";
import type { EnvoiPlanifie } from "@/lib/conversations/envoi-lead";

export function OngletsConversation({
  ongletInitial,
  children,
  leadId,
  initialDraft,
  hasPhone,
  hasEmail,
  leadEmail,
  planifies = [],
}: {
  ongletInitial: string;
  children: ReactNode;
  leadId: string;
  initialDraft: string;
  hasPhone: boolean;
  hasEmail: boolean;
  leadEmail?: string;
  planifies?: EnvoiPlanifie[];
}) {
  const [onglet, setOnglet] = useState(ongletInitial);
  const canal = onglet === "textos" ? "sms" : onglet === "courriels" ? "email" : null;
  return (
    <>
      <Tabs value={onglet} onValueChange={setOnglet}>
        {children}
      </Tabs>
      {canal && (
        <div className="border-t pt-3">
          <ConversationBox
            leadId={leadId}
            initialDraft={initialDraft}
            hasPhone={hasPhone}
            hasEmail={hasEmail}
            leadEmail={leadEmail}
            canalImpose={canal}
            planifies={planifies.filter((e) => (canal === "sms" ? e.canal === "SMS" : e.canal === "COURRIEL"))}
          />
        </div>
      )}
    </>
  );
}
