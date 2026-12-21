import type { RegistreSst, RegistreSstNote } from "@prisma/client";
import { CAS_GRAVES, LIBELLE_CAS_GRAVE, LIBELLE_SUITE_SST, LIBELLE_TYPE_SST, estAccidentGrave, type CasGrave, type SuiteSst, type TypeSst } from "@/lib/sst/regles";
import { dateHeureLisible, dateLisible } from "@/lib/sst/lecture";

/** Lecture d'une entrée du registre (téléphone et bureau). Composant serveur : l'accès est contrôlé par la page. */
export function FicheSst({ e, projet, notes, noms }: { e: RegistreSst; projet: { name: string } | null; notes: RegistreSstNote[]; noms: Record<string, string> }) {
  const lignes: [string, string | null | undefined][] = [
    ["Type", LIBELLE_TYPE_SST[e.type as TypeSst] ?? e.type],
    ["Date", `${dateLisible(e.date)}${e.heure ? ` à ${e.heure}` : ""}`],
    ["Travailleur", [e.travailleurNom, e.poste].filter(Boolean).join(", ")],
    ["Chantier", projet?.name],
    ["Lieu", e.lieu],
    ["Ce qui s'est passé", e.description],
    ["Blessure", e.blessure],
    ["Premiers secours", e.premiersSecours],
    ["Secouriste", e.secouristeNom],
    ["Ensuite", e.suite ? LIBELLE_SUITE_SST[e.suite as SuiteSst] : null],
    ["Transporté par", e.transportPar],
    ["Témoin(s)", e.temoin],
    ["Arrêt de travail", e.arretTravail ? "Oui" : "Non"],
    ["Inscrite par", e.creeParId ? noms[e.creeParId] : null],
  ];
  const cas = e.casGraves.filter((c): c is CasGrave => (CAS_GRAVES as readonly string[]).includes(c));
  return (
    <div className="space-y-4">
      {estAccidentGrave(cas) ? (
        <div className="rounded-xl border-2 border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          <p className="font-semibold">Accident grave</p>
          <ul className="list-inside list-disc">
            {cas.map((c) => (
              <li key={c}>{LIBELLE_CAS_GRAVE[c]}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <dl className="divide-y rounded-xl border">
        {lignes
          .filter(([, v]) => v)
          .map(([l, v]) => (
            <div key={l} className="grid gap-1 p-3 sm:grid-cols-3">
              <dt className="text-sm text-muted-foreground">{l}</dt>
              <dd className="whitespace-pre-wrap text-sm sm:col-span-2">{v}</dd>
            </div>
          ))}
      </dl>
      <p className="text-sm text-muted-foreground">
        {e.signedAt ? `Signée par ${e.signedName ?? ""} le ${dateHeureLisible(e.signedAt)}. L'entrée ne se modifie plus : les corrections sont des notes datées.` : "Pas encore signée par le travailleur."}
      </p>
      {notes.length ? (
        <section className="space-y-2">
          <h2 className="text-base font-semibold">Notes de correction</h2>
          {notes.map((n) => (
            <div key={n.id} className="rounded-lg border p-3 text-sm">
              <p className="text-xs text-muted-foreground">
                {dateHeureLisible(n.createdAt)}
                {n.creeParId && noms[n.creeParId] ? `, ${noms[n.creeParId]}` : ""}
              </p>
              <p className="whitespace-pre-wrap">{n.texte}</p>
            </div>
          ))}
        </section>
      ) : null}
    </div>
  );
}
