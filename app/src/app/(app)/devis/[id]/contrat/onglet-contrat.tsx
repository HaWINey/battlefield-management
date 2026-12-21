/**
 * Plan 22 — onglet « Contrat » de la fiche soumission (composant SERVEUR) : prépare des données sérialisables pour
 * les composants client (garantie, précisions, clauses, suggestions IA, validation) et affiche l'aperçu du contrat
 * rempli. Toute la logique est dans lib/contrat/ ; rien n'est recalculé ici.
 */
import { AlertTriangle, Download, Info } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/utils";
import { LIBELLE_STATUT, type StatutContrat } from "@/lib/contrat/empreinte";
import { GAR } from "@/lib/contrat/garantie-textes";
import { dureeTexte } from "@/lib/contrat/garantie";
import { contratIaActif, titreClause } from "@/lib/contrat/ia";
import { lireContratSigne } from "@/lib/contrat/lecture";
import { STYLES_CONTRAT } from "@/lib/contrat/rendu-html";
import type { EtatContrat } from "@/lib/contrat/service";
import { GarantieEditeur } from "./garantie-editeur";
import { Precisions } from "./precisions";
import { ListeClauses } from "./clauses";
import { SuggestionsIa } from "./suggestions-ia";
import { BoutonValider } from "./validation";
import type { ClauseVue, PrecisionsVue, SuggestionVue } from "./types";

/** Variante de badge du statut (mêmes couleurs que la pastille de l'onglet). */
const VARIANTE_STATUT: Record<StatutContrat, "warning" | "success" | "destructive"> = { A_FAIRE: "warning", VALIDE: "success", A_REVALIDER: "destructive" };

/** Suggestions IA enregistrées (JSON de la fiche) : seules les entrées bien formées sont gardées. */
function lireSuggestions(v: unknown): { code: string; action: "activer" | "desactiver"; justification: string }[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((s) => {
    const o = s as Record<string, unknown> | null;
    if (!o || typeof o.code !== "string" || (o.action !== "activer" && o.action !== "desactiver")) return [];
    return [{ code: o.code, action: o.action, justification: typeof o.justification === "string" ? o.justification : "" }];
  });
}

/** Date sans heure (AAAA-MM-JJ) en toutes lettres, sans décalage de fuseau. */
const jourLong = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("fr-CA", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`)) : null;

const ETAT_GARANTIE: Record<string, string> = {
  EN_VIGUEUR: "En vigueur",
  EN_ATTENTE_FIN_TRAVAUX: "Commence à la fin des travaux",
  EXPIREE: "Expirée",
  AUCUNE: "Aucune garantie",
};

export async function OngletContrat({ etat }: { etat: EtatContrat }) {
  const quoteId = etat.quoteId;
  if (etat.signee) return <ContratSigneResume quoteId={quoteId} />;

  const iaActif = await contratIaActif();
  const titres = new Map(etat.clauses.map((c) => [c.code, titreClause(c)]));
  const brutes = etat.suggestionsIa == null ? null : lireSuggestions(etat.suggestionsIa);
  const suggestions: SuggestionVue[] = (brutes ?? []).flatMap((s) => {
    const c = etat.clauses.find((x) => x.code === s.code);
    if (!c) return [];
    return [{ ...s, titre: titres.get(s.code) ?? s.code, appliquee: c.proposition.inclure === (s.action === "activer") }];
  });
  const clauses: ClauseVue[] = etat.clauses.map((c) => ({
    code: c.code,
    section: c.section,
    titre: titres.get(c.code) ?? c.code,
    obligatoire: c.obligatoire,
    inclure: c.proposition.inclure,
    raison: c.proposition.raison,
    source: c.proposition.source,
    suggestion: iaActif ? suggestions.find((s) => s.code === c.code && !s.appliquee) ?? null : null,
  }));
  const { corrections, contexte, analyse } = etat;
  const precisions: PrecisionsVue = {
    detecte: {
      anneeConstruction: contexte.anneeConstruction,
      dureeJours: contexte.dureeJours,
      // Avec une correction, l'étiquette reflète la correction : la détection seule n'est pas connue ici.
      copropriete: corrections.copropriete == null ? { active: analyse.etiquettes.COPRO.active, raison: analyse.etiquettes.COPRO.raison } : null,
      constructionNeuve: corrections.constructionNeuve == null ? { active: analyse.etiquettes.NEUF.active, raison: analyse.etiquettes.NEUF.raison } : null,
    },
    corrections: {
      anneeConstruction: corrections.anneeConstruction ?? null,
      copropriete: corrections.copropriete ?? null,
      constructionNeuve: corrections.constructionNeuve ?? null,
      dureeJours: corrections.dureeJours ?? null,
    },
  };
  const garanties = etat.garanties.map((g) => ({
    typeTravaux: g.typeTravaux, libelle: g.libelle, dureeMois: g.dureeMois, couverture: g.couverture, exclusions: g.exclusions, visitesMax: g.visitesMax, ordre: g.ordre, confirmee: g.confirmee,
  }));

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-6">
        {/* ── Statut et validation ── */}
        <section className="space-y-3 rounded-lg border p-4" aria-labelledby="titre-statut-contrat">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id="titre-statut-contrat" className="text-base font-semibold">Contrat d&apos;entreprise</h3>
            <Badge variant={VARIANTE_STATUT[etat.statut]}>{LIBELLE_STATUT[etat.statut]}</Badge>
            <span className="text-xs text-muted-foreground">Modèle v{etat.modele.version}</span>
          </div>
          {etat.statut === "A_FAIRE" && <p className="text-sm text-muted-foreground">Vérifiez la garantie, les précisions et les clauses, puis validez : le contrat validé est exigé avant d&apos;envoyer la soumission.</p>}
          {etat.statut === "VALIDE" && (
            <p className="text-sm text-muted-foreground">Validé le {formatDateTime(etat.valideLe)}{etat.valideParNom ? ` par ${etat.valideParNom}` : ""}.</p>
          )}
          {etat.statut === "A_REVALIDER" && (
            <p className="text-sm">
              La soumission, le client, la garantie ou les clauses ont changé depuis la validation
              {etat.valideLe ? ` du ${formatDateTime(etat.valideLe)}${etat.valideParNom ? ` par ${etat.valideParNom}` : ""}` : ""} : le contrat est à revalider avant l&apos;envoi.
            </p>
          )}

          {etat.manquants.length > 0 && (
            <div role="alert" className="rounded-md border border-destructive/50 bg-destructive/10 p-3 text-sm">
              <p className="flex items-center gap-1.5 font-medium text-destructive"><AlertTriangle className="h-4 w-4" /> À compléter avant de valider</p>
              <ul className="mt-1 ml-5 list-disc space-y-0.5">
                {etat.manquants.map((m) => <li key={m}>{m}</li>)}
              </ul>
            </div>
          )}
          {etat.avertissements.length > 0 && (
            <div className="rounded-md border bg-muted/40 p-3 text-sm">
              <p className="flex items-center gap-1.5 font-medium"><Info className="h-4 w-4" /> À vérifier</p>
              <ul className="mt-1 ml-5 list-disc space-y-0.5 text-muted-foreground">
                {etat.avertissements.map((a) => <li key={a}>{a}</li>)}
              </ul>
            </div>
          )}
          {!etat.pdfGarantieAJour && (
            <div className="rounded-md border bg-muted/40 p-3 text-sm">
              <p className="flex items-center gap-1.5 font-medium"><Info className="h-4 w-4" /> PDF de soumission à refaire</p>
              <p className="mt-1 text-muted-foreground">
                La garantie imprimée dans le PDF de soumission diffère de la garantie choisie ici. Au moment de valider, le PDF sera refait avec la garantie choisie (même numéro, même lien de signature).
              </p>
            </div>
          )}

          <BoutonValider quoteId={quoteId} manquants={etat.manquants} dejaValide={etat.statut === "VALIDE"} />
        </section>

        <GarantieEditeur key={JSON.stringify(garanties)} quoteId={quoteId} lignes={garanties} couvertureDefaut={GAR.couvertureDefaut} />
        <Precisions key={JSON.stringify(precisions.corrections)} quoteId={quoteId} vue={precisions} />
        <ListeClauses quoteId={quoteId} clauses={clauses} lectureSeule={false} />
        {iaActif && <SuggestionsIa quoteId={quoteId} suggestions={suggestions} dejaDemandees={brutes != null} />}
      </div>

      {/* ── Aperçu en direct : HTML produit et échappé par lib/contrat/rendu-html.ts ── */}
      <div className="min-w-0">
        <section className="space-y-2 lg:sticky lg:top-4" aria-labelledby="titre-apercu-contrat">
          <h3 id="titre-apercu-contrat" className="text-base font-semibold">Aperçu du contrat rempli</h3>
          <p className="text-xs text-muted-foreground">Tel que le client le lira sur la page de signature. Mis à jour après chaque changement enregistré.</p>
          <style dangerouslySetInnerHTML={{ __html: STYLES_CONTRAT }} />
          <div className="max-h-[75vh] overflow-y-auto rounded-lg border bg-white p-4 shadow-sm sm:p-6">
            <div className="contrat" dangerouslySetInnerHTML={{ __html: etat.html }} />
          </div>
        </section>
      </div>
    </div>
  );
}

/** Soumission signée : contrat figé, lecture seule. */
async function ContratSigneResume({ quoteId }: { quoteId: string }) {
  const contrats = await lireContratSigne({ quoteId });
  const c = contrats?.[0] ?? null;
  return (
    <section className="space-y-4 rounded-lg border p-4" aria-labelledby="titre-contrat-signe">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="titre-contrat-signe" className="text-base font-semibold">Contrat signé</h3>
        <Badge variant="success">Signé</Badge>
        {c && <span className="text-xs text-muted-foreground">Modèle v{c.modeleVersion}</span>}
      </div>
      {!c ? (
        <p className="text-sm text-muted-foreground">
          Cette soumission a été signée sans contrat d&apos;entreprise enregistré (signature d&apos;avant le contrat, ou copie figée absente). Rien n&apos;est modifiable ici.
        </p>
      ) : (
        <>
          <p className="text-sm">
            Signé par <strong>{c.signePar}</strong> le {formatDateTime(c.signeLe)}. Le contrat signé ne change plus jamais ({c.clausesRetenues.length} clauses retenues).
          </p>
          <div className="space-y-2">
            <p className="text-sm font-medium">Garanties</p>
            {c.garanties.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucune ligne de garantie.</p>
            ) : (
              <ul className="space-y-2">
                {c.garanties.map((g, i) => (
                  <li key={i} className="space-y-0.5 rounded-md border p-3 text-sm">
                    <p className="font-medium">{g.travaux}</p>
                    <p className="text-muted-foreground">
                      {dureeTexte(g.dureeMois)}
                      {g.dureeMois > 0 ? ` · ${g.visitesMax} visite${g.visitesMax > 1 ? "s" : ""} de retour max.` : ""}
                      {" · "}{ETAT_GARANTIE[g.etat] ?? g.etat}
                    </p>
                    {g.dureeMois > 0 && (
                      <p className="text-muted-foreground">
                        Début : {jourLong(g.debut) ?? "à la fin des travaux"} · Expiration : {jourLong(g.expiration) ?? "selon la fin des travaux"}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <a
            href={`/api/fichiers/soumission/${quoteId}/contrat-signe`}
            className="inline-flex h-9 items-center gap-2 rounded-full border border-input bg-background px-3 text-sm font-medium hover:bg-accent/10"
          >
            <Download className="h-4 w-4" /> Télécharger le contrat signé
          </a>
        </>
      )}
    </section>
  );
}
