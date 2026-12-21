import type { ActivityType } from "@prisma/client";
import { activityTypeLabel } from "@/lib/labels";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/utils";

export interface ActivityItem {
  id: string;
  type: ActivityType;
  contenu: string;
  createdAt: Date | string;
  userName?: string | null;
}

export function ActivityList({ activities }: { activities: ActivityItem[] }) {
  if (activities.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">Aucune activité.</p>;
  }
  return (
    <ul className="space-y-3">
      {activities.map((a) => (
        <li key={a.id} className="flex gap-3 border-b pb-3 last:border-0">
          <div className="flex-1">
            <div className="mb-1 flex items-center gap-2">
              <Badge variant="muted">{activityTypeLabel[a.type]}</Badge>
              <span className="text-xs text-muted-foreground">
                {formatDateTime(a.createdAt)}
                {a.userName ? ` · ${a.userName}` : ""}
              </span>
            </div>
            <p className="whitespace-pre-wrap text-sm">{a.contenu}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}
