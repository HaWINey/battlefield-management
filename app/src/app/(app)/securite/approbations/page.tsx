import Link from "next/link";
import { redirect } from "next/navigation";
import { outilBanquePrive, peutVoirBanqueDe } from "@/lib/finances-privees/verrou";
import { prismaOrg } from "@/lib/organisation/db";
import { peutApprouverActionsIa, requireRole } from "@/lib/session";
import { formatDateTime } from "@/lib/utils";
import { expirerDemandesEchues } from "@/lib/ai/actions-en-attente";
import { EXPIRATION_LIBELLE, EXPIRATION_MS } from "@/lib/ai/tool-policy";
import { decrireDemande, libelleGenre, type DescriptionDemande, type GenreDemande } from "@/lib/ai/description-demande";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { BoutonsDecision } from "./boutons";

export const dynamic = "force-dynamic";

const STATUT: Record<string, { libelle: string; variante: "default" | "success" | "destructive" | "secondary" | "outline" }> = {
  EN_ATTENTE: { libelle: "En attente", variante: "default" },
  APPROUVEE: { libelle: "Approuvée", variante: "success" },
  REFUSEE: { libelle: "Refusée", variante: "secondary" },
  ECHOUEE: { libelle: "Échouée", variante: "destructive" },
  EXPIREE: { libelle: "Expirée", variante: "outline" },
};

/** Couleur de la bande et de l'étiquette : on voit d'un coup d'œil si ça part dehors, touche l'argent ou supprime. */
const COULEUR_GENRE: Record<GenreDemande, { bande: string; etiquette: string }> = {
  envoi: { bande: "border-l-info", etiquette: "bg-info-doux text-info" },
  argent: { bande: "border-l-warning", etiquette: "bg-warning-doux text-warning" },
  suppression: { bande: "border-l-destructive", etiquette: "bg-destructive-doux text-destructive" },
  autre: { bande: "border-l-muted-foreground", etiquette: "bg-muted text-foreground" },
};

const CANAL: Record<string, string> = { "mcp-oauth": "connecteur IA (Claude, ChatGPT, Grok…)", crm: "écran du CRM", "mcp-jeton": "jeton MCP", api: "API publique (clé)" };

function resteAvantExpiration(creee: Date, maintenant: number): string {
  const ms = creee.getTime() + EXPIRATION_MS - maintenant;
  if (ms <= 0) return "expire maintenant";
  const h = Math.floor(ms / 3_600_000);
  const min = Math.floor((ms % 3_600_000) / 60_000);
  return `expire dans ${h ? `${h} h ` : ""}${min} min`;
}

/**
 * Approbations IA : actions sensibles (envoi externe, argent, suppression) demandées par un agent IA
 * par MCP. Rien n'est exécuté avant « Approuver ». Sans décision, une demande expire après 12 h.
 * SUPERADMIN, ou ADMIN d'une organisation non opératrice (vérifié côté serveur).
 */
export default async function ApprobationsPage() {
  const moi = await requireRole("SUPERADMIN", "ADMIN");
  if (!peutApprouverActionsIa(moi)) redirect("/dashboard"); // Exemple : SUPERADMIN seulement
  await expirerDemandesEchues();
  const { db } = await prismaOrg();
  const [toutesEnAttente, toutesRecentes] = await Promise.all([
    db.actionEnAttente.findMany({ where: { statut: "EN_ATTENTE" }, orderBy: { createdAt: "asc" }, take: 100 }),
    db.actionEnAttente.findMany({ where: { statut: { not: "EN_ATTENTE" } }, orderBy: { updatedAt: "desc" }, take: 30 }),
  ]);
  // Plan 20 : les demandes qui touchent la banque de Exemple ne sont montrées qu'à Alex Admin.
  const banque = peutVoirBanqueDe(moi);
  const garder = async <T extends { outil: string }>(l: T[]): Promise<T[]> => {
    if (banque) return l;
    const prives = await Promise.all(l.map((a) => outilBanquePrive(a.outil)));
    return l.filter((_, i) => !prives[i]);
  };
  const [enAttente, recentes] = await Promise.all([garder(toutesEnAttente), garder(toutesRecentes)]);
  const decrire = (l: { outil: string; arguments: unknown }[]) => Promise.all(l.map((a) => decrireDemande(db, a.outil, a.arguments)));
  const [descAttente, descRecentes] = await Promise.all([decrire(enAttente), decrire(recentes)]);

  // Même outil + mêmes arguments demandés plusieurs fois : on le signale (une seule approbation suffit).
  const cle = (a: { outil: string; arguments: unknown }) => `${a.outil}|${JSON.stringify(a.arguments)}`;
  const nbParCle = new Map<string, number>();
  for (const a of enAttente) nbParCle.set(cle(a), (nbParCle.get(cle(a)) ?? 0) + 1);
  const maintenant = Date.now();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Approbations IA"
        description={`Envois, argent et suppressions demandés par un agent IA : rien n'est fait sans votre décision. Sans décision, une demande expire après ${EXPIRATION_LIBELLE}.`}
        stats={[{ label: "En attente", valeur: enAttente.length, alerte: enAttente.length > 0 }]}
      />

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">En attente</h2>
        {enAttente.length === 0 && <p className="text-sm text-muted-foreground">Aucune demande en attente.</p>}
        {enAttente.map((a, i) => (
          <CarteDemande
            key={a.id}
            id={a.id}
            d={descAttente[i]}
            outil={a.outil}
            args={a.arguments}
            meta={`Demandée ${formatDateTime(a.createdAt)} par ${a.creeeParNom} (${CANAL[a.canal] ?? a.canal}) · ${resteAvantExpiration(a.createdAt, maintenant)}`}
            doublons={(nbParCle.get(cle(a)) ?? 1) - 1}
          />
        ))}
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Décisions récentes</h2>
        {recentes.length === 0 && <p className="text-sm text-muted-foreground">Aucune décision pour l&apos;instant.</p>}
        <ul className="divide-y rounded-lg border bg-card">
          {recentes.map((a, i) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 p-3 text-sm">
              <Badge variant={STATUT[a.statut]?.variante ?? "default"}>{STATUT[a.statut]?.libelle ?? a.statut}</Badge>
              <span className="font-medium">{descRecentes[i].titre}</span>
              {descRecentes[i].personne && <span>— {descRecentes[i].personne}</span>}
              <span className="text-muted-foreground">
                {a.decideeLe ? formatDateTime(a.decideeLe) : ""} {a.decideeParNom ? `· ${a.decideeParNom}` : ""}
              </span>
              {a.erreur && <span className="w-full text-xs text-destructive">{a.erreur}</span>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function CarteDemande({ id, d, outil, args, meta, doublons }: { id: string; d: DescriptionDemande; outil: string; args: unknown; meta: string; doublons: number }) {
  const c = COULEUR_GENRE[d.genre];
  const courts = d.details.filter((x) => !x.long);
  const longs = d.details.filter((x) => x.long);
  return (
    <article className={`space-y-3 rounded-lg border border-l-4 bg-card p-4 ${c.bande}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded px-2 py-0.5 text-xs font-semibold ${c.etiquette}`}>{libelleGenre(d.genre)}</span>
            {doublons > 0 && <span className="rounded bg-muted px-2 py-0.5 text-xs">Demandée {doublons + 1} fois : une seule approbation suffit</span>}
          </div>
          <h3 className="text-base font-semibold leading-snug">{d.titre}</h3>
          {d.personne && <p className="text-sm">Pour : <span className="font-medium">{d.personne}</span></p>}
          <p className="text-xs text-muted-foreground">{meta}</p>
        </div>
        <BoutonsDecision id={id} titre={d.titre} />
      </div>

      {(d.cibles.length > 0 || courts.length > 0) && (
        <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          {d.cibles.map((x, i) => (
            <div key={`c${i}`} className="contents">
              <dt className="text-muted-foreground">{x.quoi}</dt>
              <dd>{x.lien ? <Link href={x.lien} className="underline underline-offset-2 hover:text-primary">{x.texte}</Link> : x.texte}</dd>
            </div>
          ))}
          {courts.map((x, i) => (
            <div key={`d${i}`} className="contents">
              <dt className="text-muted-foreground">{x.libelle}</dt>
              <dd className="break-words">{x.valeur}</dd>
            </div>
          ))}
        </dl>
      )}

      {longs.map((x, i) => (
        <div key={`l${i}`} className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">{x.libelle}</p>
          <p className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded border bg-muted/50 p-3 text-sm">{x.valeur}</p>
        </div>
      ))}

      {d.explication && <p className="text-xs text-muted-foreground">{d.explication}</p>}

      <details className="text-xs">
        <summary className="cursor-pointer text-muted-foreground">Détails techniques</summary>
        <p className="mt-2 font-mono">{outil}</p>
        <pre className="mt-1 max-h-80 overflow-auto whitespace-pre-wrap break-words rounded bg-muted p-3">{JSON.stringify(args, null, 2)}</pre>
      </details>
    </article>
  );
}
