import { redirect } from "next/navigation";
import { ShieldCheck, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { currentUser } from "@/lib/session";
import { ROLES_OAUTH, validerDemande } from "@/lib/mcp/oauth";
import { getOrgId } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { prisma } from "@/lib/prisma";
import { repondre } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Autoriser un assistant IA — Battlefield Management" };

const CHAMPS = ["client_id", "redirect_uri", "response_type", "state", "code_challenge", "code_challenge_method", "resource"] as const;

function Cadre({ children }: { children: React.ReactNode }) {
  return <main className="flex min-h-dvh items-center justify-center bg-muted/40 p-4">{children}</main>;
}

export default async function AutoriserPage({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const p: Record<string, string> = {};
  for (const k of CHAMPS) {
    const v = searchParams[k];
    if (typeof v === "string") p[k] = v;
  }
  const user = await currentUser();
  if (!user) redirect(`/login?callbackUrl=${encodeURIComponent(`/oauth/authorize?${new URLSearchParams(p)}`)}`);

  const v = validerDemande(p);
  // Le connecteur n'opère QUE dans l'organisation active (étape 7 R11) : on l'annonce.
  const orgId = await getOrgId();
  const operatrice = orgId === ORG_OPERATEUR_ID;
  const entreprise = (await prisma.organization.findUnique({ where: { id: orgId }, select: { nom: true } }))?.nom ?? "votre entreprise";
  const roleOk = (ROLES_OAUTH as readonly string[]).includes(user.role);
  // Nom déclaré par l'application à son inscription (« Claude » par défaut s'il n'en donne pas) : on montre aussi l'hôte
  // RÉEL de l'adresse de retour, seul fiable (liste fermée de lib/mcp/oauth-jetons.ts).
  const hote = v.ok ? new URL(v.d.redirectUri).host : "";

  if (!v.ok || !roleOk) {
    return (
      <Cadre>
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <TriangleAlert className="h-5 w-5 text-destructive" /> Connexion impossible
            </CardTitle>
            <CardDescription>
              {!roleOk ? "Seul un administrateur peut brancher un assistant IA (Claude, ChatGPT, Grok…) sur le CRM." : v.ok ? "" : v.message}
            </CardDescription>
          </CardHeader>
        </Card>
      </Cadre>
    );
  }

  return (
    <Cadre>
      <Card className="w-full max-w-md shadow-xl" data-oauth-consentement>
        <CardHeader className="space-y-2">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <CardTitle className="text-xl">Autoriser « {v.d.nomClient} » ({hote}) ?</CardTitle>
          <CardDescription>
            Connecté en tant que <strong>{user.name ?? user.email}</strong>. « {v.d.nomClient} » ({hote}) aura accès au CRM de <strong>{entreprise}</strong> seulement (aucune autre entreprise), en ton nom :
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>lire le CRM de {entreprise} : clients, leads, projets, soumissions, factures, comptabilité{operatrice ? " (SQL en lecture)" : ""} ;</li>
            <li>créer et modifier : clients, leads, projets, soumissions, factures, dépenses, notes ;</li>
            <li>envoyer une soumission à un client (il doit te demander confirmation avant) ;</li>
            {operatrice && <li>stats des réseaux sociaux et Meta Ads, et publications Postiz (brouillon ou planifiées) ;</li>}
            {operatrice && <li>ChatbotX : conversations, stats, réponses aux clients et activation des automatisations (avec ta confirmation).</li>}
          </ul>
          <p className="text-xs text-muted-foreground">
            Accès renouvelé automatiquement pendant 90 jours. Pour le couper : débranche le connecteur dans l'application ({hote}), ou demande la révocation de tous les accès.
          </p>
          <form action={repondre} className="flex gap-2">
            {CHAMPS.map((k) => (p[k] ? <input key={k} type="hidden" name={k} value={p[k]} /> : null))}
            {!p.redirect_uri && <input type="hidden" name="redirect_uri" value={v.d.redirectUri} />}
            <Button type="submit" name="decision" value="refuser" variant="outline" className="flex-1">
              Refuser
            </Button>
            <Button type="submit" name="decision" value="autoriser" className="flex-1">
              Autoriser
            </Button>
          </form>
          <p className="text-[11px] text-muted-foreground/80">Retour vers : {hote}</p>
        </CardContent>
      </Card>
    </Cadre>
  );
}
