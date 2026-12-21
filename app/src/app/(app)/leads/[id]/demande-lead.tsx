/**
 * Bloc « La demande » en haut de la fiche lead : la demande STRUCTURÉE (lib/leads/details.ts) — type de travaux,
 * budget et échéance en évidence, puis le reste en étiquettes/valeurs — et le texte d'origine, repliable.
 * Composant serveur, HTML simple (grille qui passe sur une colonne au téléphone, <details> natif) : aucun état client.
 */
import { formatCAD } from "@/lib/utils";
import type { LeadDetails } from "@/lib/leads/details";

function Tuile({ label, valeur }: { label: string; valeur?: string }) {
  return (
    <div className="min-w-0 rounded-md border bg-muted/30 px-3 py-2">
      <p className="text-2xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={valeur ? "break-words text-base font-semibold leading-snug" : "text-sm italic text-muted-foreground"}>{valeur ?? "Non précisé"}</p>
    </div>
  );
}

function Ligne({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-sm">{children}</dd>
    </div>
  );
}

const METHODE: Record<string, string> = {
  formulaire: "Lu du formulaire",
  ia: "Résumé par l'IA",
  texte: "Texte du client",
};

export function DemandeLead({ details, description }: { details: LeadDetails | null; description: string | null }) {
  if (!details && !description) return null;
  const d = details;
  const lieu = d ? [d.adresse, d.ville, d.codePostal].filter(Boolean).join(", ") : "";
  const proprio = d ? [d.proprietaire, d.typePropriete].filter(Boolean).join(" · ") : "";
  const lignes: [string, React.ReactNode][] = d
    ? ([
        ["Étape du projet", d.etape],
        ["Intention", d.intention],
        ["Lieu des travaux", lieu || undefined],
        ["Propriétaire / propriété", proprio || undefined],
        ["Contact préféré", d.contactPrefere],
        ["Disponibilités", d.disponibilites],
        ["Provenance", d.provenance],
        ["Campagne", d.campagne],
        ["Publicité", d.publicite],
        ["Qualifié par le formulaire", d.qualifieFormulaire === undefined ? undefined : d.qualifieFormulaire ? "Oui" : "Non"],
        ["Référence", d.reference],
        ["Coût du lead", d.coutLead ? formatCAD(d.coutLead) : undefined],
      ].filter(([, v]) => v) as [string, React.ReactNode][])
    : [];

  return (
    <section aria-label="La demande" className="mb-6 rounded-lg border bg-card p-4 text-card-foreground shadow-sm sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">La demande</h2>
        {d && <span className="text-xs text-muted-foreground">{METHODE[d.methode] ?? ""}</span>}
      </div>

      {d?.sollicitation && (
        <p className="mb-3 rounded bg-warning-doux px-2 py-1 text-sm font-medium text-warning">
          ⚠️ Probablement une sollicitation (vente de services), pas une demande de travaux.
        </p>
      )}
      {d?.horsZone && (
        <p className="mb-3 rounded bg-warning-doux px-2 py-1 text-sm font-medium text-warning">Hors zone (code postal)</p>
      )}

      {d && (
        <>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Tuile label="Travaux" valeur={d.typeTravaux} />
            <Tuile label="Budget" valeur={d.budget} />
            <Tuile label="Quand" valeur={d.echeance} />
          </div>
          {d.resume && <p className="mt-3 whitespace-pre-line break-words text-sm leading-relaxed">{d.resume}</p>}
          {lignes.length > 0 && (
            <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 border-t pt-3 sm:grid-cols-2">
              {lignes.map(([l, v]) => (
                <Ligne key={l} label={l}>{v}</Ligne>
              ))}
            </dl>
          )}
          {d.reponses && d.reponses.length > 0 && (
            <dl className="mt-3 space-y-2 border-t pt-3">
              {d.reponses.map((r, i) => (
                <Ligne key={i} label={r.question}>{r.reponse}</Ligne>
              ))}
            </dl>
          )}
          {d.liens && d.liens.length > 0 && (
            <p className="mt-3 flex flex-wrap gap-3 border-t pt-3 text-sm">
              {d.liens.map((l) => (
                <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline">
                  {l.libelle}
                </a>
              ))}
            </p>
          )}
        </>
      )}

      {description &&
        (d ? (
          <details className="mt-3 border-t pt-3">
            <summary className="cursor-pointer select-none py-1 text-sm text-muted-foreground">Texte d&apos;origine</summary>
            <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">{description}</p>
          </details>
        ) : (
          <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{description}</p>
        ))}
    </section>
  );
}
