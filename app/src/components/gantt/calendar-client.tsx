"use client";

import dynamic from "next/dynamic";
import type { Horaire, LeadOption } from "./calendar-view";
import type { EvenementCalendrier, MembreEquipe } from "@/lib/planification/evenements-types";

const CalendarViewDyn = dynamic(
  () => import("./calendar-view").then((m) => m.CalendarView),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-lg border bg-card p-10 text-center text-sm text-muted-foreground">
        Chargement du calendrier…
      </div>
    ),
  },
);

export function CalendarClient(props: {
  events: EvenementCalendrier[];
  leads?: LeadOption[];
  canManage?: boolean;
  equipe?: MembreEquipe[];
  bureauConfigure?: boolean;
  moi?: string;
  peutAssignerAutres?: boolean;
  horaires?: Horaire[];
}) {
  return <CalendarViewDyn {...props} />;
}
