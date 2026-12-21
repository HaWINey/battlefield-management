import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { ApercuEnvoi } from "./apercu-envoi";
import { donneesApercuEnvoi } from "./donnees";

export const dynamic = "force-dynamic";

/**
 * Aperçu du courriel et du texto que le client reçoit avec sa soumission — RIEN n'est envoyé ici.
 * Même texte que l'envoi réel (lib/soumission-courriel.ts, appelé par lib/send-quote-core.ts). Le même aperçu est
 * montré dans le panneau « Prêt à envoyer » de la fiche (L4-10) : cette page reste pour le lien direct.
 */
export default async function ApercuCourrielPage({ params }: { params: { id: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const quote = await (await prismaOrg()).db.quote.findUnique({ where: { id: params.id }, include: { client: true, lead: { include: { contacts: { orderBy: { ordre: "asc" }, take: 1 } } } } });
  if (!quote) notFound();
  const d = await donneesApercuEnvoi(quote);
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href={`/devis/${quote.id}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Soumission {quote.numero}</Link>
      <div>
        <h1 className="text-xl font-semibold">Aperçu du courriel et du texto au client</h1>
        <p className="text-sm text-muted-foreground">Voici exactement ce que le client reçoit quand vous cliquez « Envoyer au client ». Rien n&apos;est envoyé depuis cette page.</p>
      </div>
      <ApercuEnvoi d={d} />
    </div>
  );
}
