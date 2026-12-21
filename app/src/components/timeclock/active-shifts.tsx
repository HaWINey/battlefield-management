"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { MapPin, AlertTriangle, Coffee } from "lucide-react";
import { elapsedLabel } from "@/lib/timeclock";
import { Badge } from "@/components/ui/badge";

export interface ActiveShift {
  id: string;
  employeeId: string;
  employeeNom: string;
  projectName: string | null;
  clockIn: string;
  onBreak: boolean;
  withinGeofence: boolean | null;
}

export function ActiveShifts({ shifts }: { shifts: ActiveShift[] }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  if (shifts.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">Personne au travail actuellement.</p>;
  }

  return (
    <ul className="divide-y">
      {shifts.map((s) => (
        <li key={s.id} className="flex items-center justify-between gap-3 py-3">
          <div className="min-w-0">
            <p className="font-medium">
              <Link href={`/equipe/employes/${s.employeeId}`} className="hover:underline">
                {s.employeeNom}
              </Link>
              {s.onBreak && (
                <Badge variant="warning" className="ml-2 gap-1">
                  <Coffee className="h-3 w-3" /> Pause
                </Badge>
              )}
            </p>
            <p className="text-xs text-muted-foreground">{s.projectName ?? "Sans chantier"}</p>
          </div>
          <div className="flex items-center gap-2 text-right">
            {s.withinGeofence === false && (
              <span title="Hors de la zone du chantier">
                <AlertTriangle className="h-4 w-4 text-warning" />
              </span>
            )}
            {s.withinGeofence === true && <MapPin className="h-4 w-4 text-success" />}
            <span className="font-mono text-sm tabular-nums">
              {elapsedLabel(s.clockIn, new Date(now))}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
