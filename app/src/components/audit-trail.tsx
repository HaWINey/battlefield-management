import type { AuditEntity, AuditAction } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { formatDateTime } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

const ACTION_LABEL: Record<AuditAction, string> = {
  CREATE: "Création",
  UPDATE: "Modification",
  DELETE: "Suppression",
};

const ACTION_VARIANT: Record<AuditAction, "success" | "default" | "destructive"> = {
  CREATE: "success",
  UPDATE: "default",
  DELETE: "destructive",
};

export async function AuditTrail({
  entityType,
  entityId,
}: {
  entityType: AuditEntity;
  entityId: string;
}) {
  const logs = await (await prismaOrg()).db.auditLog.findMany({
    where: { entityType, entityId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  if (logs.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-muted-foreground">
        Aucune modification enregistrée.
      </p>
    );
  }

  return (
    <ul className="space-y-3">
      {logs.map((l) => (
        <li key={l.id} className="border-b pb-3 last:border-0">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <Badge variant={ACTION_VARIANT[l.action]}>{ACTION_LABEL[l.action]}</Badge>
            <span className="text-xs text-muted-foreground">
              {formatDateTime(l.createdAt)} · {l.userName}
            </span>
          </div>
          <p className="text-sm">{l.summary}</p>
        </li>
      ))}
    </ul>
  );
}
