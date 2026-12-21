import { requireFinance } from "@/lib/session";
import { prisma } from "@/lib/prisma";
import { formatCAD } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ageClients, ageFournisseurs } from "@/lib/accounting/reports";
import { ComptabiliteNav } from "../../comptabilite-nav";

const buckets: { key: string; label: string }[] = [
  { key: "courant", label: "Courant" },
  { key: "j1_30", label: "1-30 j" },
  { key: "j31_60", label: "31-60 j" },
  { key: "j61_90", label: "61-90 j" },
  { key: "j90_plus", label: "90 j +" },
  { key: "credit", label: "Crédits (trop-perçu, notes de crédit)" },
];

export default async function AgesPage() {
  await requireFinance();
  const [ar, ap] = await Promise.all([ageClients(prisma), ageFournisseurs(prisma)]);

  return (
    <div>
      <PageHeader title="Âge des comptes" description="Soldes à recevoir / à payer par ancienneté" />
      <ComptabiliteNav />
      <div className="grid gap-6 lg:grid-cols-2">
        <Bloc titre="Clients à encaisser" totaux={ar.totaux} totalDu={Number(ar.totalDu)} controle={ar.controle} />
        <Bloc titre="Fournisseurs à payer" totaux={ap.totaux} totalDu={Number(ap.totalDu)} controle={ap.controle} />
      </div>
    </div>
  );
}

type Controle = { compte: string; soldeCompte: unknown; ecart: unknown };

function Bloc({ titre, totaux, totalDu, controle }: { titre: string; totaux: Record<string, unknown>; totalDu: number; controle: Controle }) {
  const ecart = controle.ecart == null ? null : Number(controle.ecart);
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center justify-between"><span>{titre}</span><span className="tabular-nums">{formatCAD(totalDu)}</span></CardTitle></CardHeader>
      <CardContent>
        <ul className="space-y-1 text-sm">
          {buckets.map((b) => (
            <li key={b.key} className="flex justify-between">
              <span className="text-muted-foreground">{b.label}</span>
              <span className="tabular-nums">{formatCAD(Number(totaux[b.key] ?? 0))}</span>
            </li>
          ))}
        </ul>
        {/* L2B-28 : contrôle — le total des pièces doit égaler le solde du compte de contrôle au même jour. */}
        {controle.soldeCompte != null && (
          <p className={`mt-3 border-t pt-2 text-xs ${ecart != null && Math.abs(ecart) >= 0.005 ? "font-medium text-destructive" : "text-muted-foreground"}`}>
            Solde du compte {controle.compte} : {formatCAD(Number(controle.soldeCompte))}
            {ecart != null && Math.abs(ecart) >= 0.005 ? ` — écart de ${formatCAD(ecart)} avec le total des pièces` : " — concorde"}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
