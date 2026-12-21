import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import QRCode from "qrcode";
import { requireRole } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { lienCrm } from "@/lib/notify-admin";
import { nomVehicule } from "@/lib/flotte/libelles";
import { lienMachine } from "@/lib/flotte/inspection-avant-usage";
import { BoutonsEtiquette } from "./boutons";

export const dynamic = "force-dynamic";
export const metadata = { title: "Étiquette QR" };

/**
 * Étiquette QR d'une machine (L9-05), à imprimer et coller sur la machine. Le QR mène à /m/machine/<jeton>, page
 * CONNECTÉE (l'employé se connecte au besoin) : le jeton seul ne donne accès à rien.
 */
export default async function EtiquetteQr({ params }: { params: { id: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const { db } = await prismaOrg();
  const v = await db.vehicle.findUnique({ where: { id: params.id }, select: { id: true, nom: true, numeroUnite: true, jetonQr: true } });
  if (!v) notFound();
  const lien = v.jetonQr ? lienMachine(lienCrm(""), v.jetonQr) : null;
  // SVG produit ici à partir de notre propre lien (aucune donnée saisie par un tiers).
  const svg = lien ? await QRCode.toString(lien, { type: "svg", margin: 1, width: 320, errorCorrectionLevel: "M" }) : null;

  return (
    <div className="space-y-4">
      <Link href={`/equipe/vehicules/${v.id}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground print:hidden">
        <ArrowLeft className="h-4 w-4" /> {nomVehicule(v)}
      </Link>
      <BoutonsEtiquette vehicleId={v.id} aUnQr={!!lien} />
      {svg && lien && (
        <div className="inline-flex w-[9cm] flex-col items-center gap-2 rounded-lg border-2 border-foreground bg-background p-4 text-center text-foreground">
          <p className="text-xl font-bold leading-tight">{nomVehicule(v)}</p>
          <div className="h-[6.5cm] w-[6.5cm] [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
          <p className="text-base font-semibold">Scanne avant d&apos;utiliser</p>
          <p className="text-sm">Inspection · Heures · Plein · Bris</p>
        </div>
      )}
      {lien && <p className="break-all text-sm text-muted-foreground print:hidden">{lien}</p>}
    </div>
  );
}
