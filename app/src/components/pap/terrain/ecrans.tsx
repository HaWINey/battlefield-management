"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §9, T2.13, T2.14, T4.1, T5.1b, T7) — écrans secondaires de l'appli vendeur :
 * aide-mémoire, filtre de ciblage, « Installer l'appli », résumé du quart, cognages refusés, QR de l'accroche-porte,
 * « Mes résultats » (composants du chantier G : <MaProgression>, <MesCommissions>).
 */
import { Component, useState, type ReactNode } from "react";
import { MaProgression, MesCommissions, QrVendeur } from "@/components/pap/motivation";
import type { FiltreCible, ResumeQuart } from "./api-terrain";
import type { CouleurPar } from "./apparence";
import { sectionsAideMemoire } from "./textes";

export function Plein({ titre, onFermer, children, pied }: { titre: string; onFermer: () => void; children: ReactNode; pied?: ReactNode }) {
  return (
    <div className="pap-panneau fixed inset-0 z-40 flex flex-col" role="dialog" aria-label={titre} style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <header className="flex shrink-0 items-center gap-2 border-b px-4 py-2 pap-bord">
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{titre}</h2>
        <button type="button" onClick={onFermer} className="pap-bouton-rond h-11 px-4 text-sm font-medium">Fermer</button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">{children}</div>
      {pied && <footer className="shrink-0 border-t px-4 pt-2 pap-bord" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>{pied}</footer>}
    </div>
  );
}

export function AideMemoire({ texte, onFermer }: { texte: string; onFermer: () => void }) {
  const sections = sectionsAideMemoire(texte);
  return (
    <Plein titre="Aide-mémoire" onFermer={onFermer}>
      <div className="space-y-5" data-testid="aide-memoire">
        {sections.map((s, i) => (
          <section key={i} className="space-y-1.5">
            {s.titre && <h3 className="text-sm font-bold uppercase tracking-wide">{s.titre}</h3>}
            <p className="whitespace-pre-line text-[17px] leading-relaxed">{s.texte}</p>
          </section>
        ))}
        {!sections.length && <p className="text-sm pap-doux">Aucun aide-mémoire : il se règle dans Réglages → Porte-à-porte.</p>}
      </div>
    </Plein>
  );
}

const ANNEE = new Date().getFullYear();

export function PanneauCiblage({ filtre, couleurPar, onAppliquer, onFermer }: { filtre: FiltreCible; couleurPar: CouleurPar; onAppliquer: (f: FiltreCible, c: CouleurPar) => void; onFermer: () => void }) {
  const [f, setF] = useState<FiltreCible>(filtre);
  const [c, setC] = useState<CouleurPar>(couleurPar);
  const nombre = (k: keyof FiltreCible, facteur = 1) => ({
    value: typeof f[k] === "number" ? String(Math.round((f[k] as number) / facteur)) : "",
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = e.target.value.replace(/\D/g, "");
      setF((x) => { const y = { ...x }; if (v) (y as Record<string, number>)[k] = Number(v) * facteur; else delete y[k]; return y; });
    },
  });
  const achatAnnees = f.achatDepuis ? ANNEE - Number(f.achatDepuis.slice(0, 4)) : null;
  return (
    <Plein
      titre="Cibler les portes"
      onFermer={onFermer}
      pied={
        <div className="flex gap-2">
          <button type="button" className="pap-puce min-h-14 flex-1 text-base" onClick={() => { setF({}); setC("statut"); onAppliquer({}, "statut"); }}>Tout montrer</button>
          <button type="button" className="pap-bouton-principal min-h-14 flex-1 text-base" onClick={() => onAppliquer(f, c)}>Appliquer</button>
        </div>
      }
    >
      <div className="space-y-5" data-testid="ciblage">
        <p className="text-sm pap-doux">Facultatif. Les portes sans la donnée au rôle sont cachées quand un filtre est actif.</p>
        <label className="block space-y-1 text-sm">Valeur du terrain, au moins (k$)<input inputMode="numeric" className="pap-champ w-full" placeholder="ex. 150" {...nombre("valeurTerrainMin", 1000)} /></label>
        <label className="block space-y-1 text-sm">Valeur de la maison, au moins (k$)<input inputMode="numeric" className="pap-champ w-full" placeholder="ex. 300" {...nombre("valeurBatimentMin", 1000)} /></label>
        <label className="block space-y-1 text-sm">
          Terrain d'au moins (pi²)
          <input inputMode="numeric" className="pap-champ w-full" placeholder="ex. 6000" value={f.aireTerrainMin ? String(Math.round(f.aireTerrainMin * 10.7639)) : ""} onChange={(e) => { const v = Number(e.target.value.replace(/\D/g, "")); setF((x) => { const y = { ...x }; if (v) y.aireTerrainMin = Math.round(v / 10.7639); else delete y.aireTerrainMin; return y; }); }} />
        </label>
        <label className="block space-y-1 text-sm">Construite en ou après<input inputMode="numeric" className="pap-champ w-full" placeholder={`ex. ${ANNEE - 3}`} {...nombre("anneeMin")} /></label>
        <div className="space-y-1 text-sm">
          <p>Achetée depuis</p>
          <div className="flex flex-wrap gap-2">
            {[null, 1, 2, 5].map((n) => (
              <button key={String(n)} type="button" className={`pap-puce min-h-11 px-3 ${achatAnnees === n || (n === null && !f.achatDepuis) ? "pap-puce-active" : ""}`}
                onClick={() => setF((x) => { const y = { ...x }; if (n) { const d = new Date(); d.setFullYear(d.getFullYear() - n); y.achatDepuis = d.toISOString().slice(0, 10); } else delete y.achatDepuis; return y; })}>
                {n === null ? "Peu importe" : `${n} an${n > 1 ? "s" : ""}`}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1 text-sm">
          <p>Couleur des épingles par</p>
          <div className="flex flex-wrap gap-2">
            {([["statut", "Statut"], ["valeur", "Valeur du terrain"], ["annee", "Année de construction"]] as const).map(([v, l]) => (
              <button key={v} type="button" className={`pap-puce min-h-11 px-3 ${c === v ? "pap-puce-active" : ""}`} onClick={() => setC(v)}>{l}</button>
            ))}
          </div>
          {c !== "statut" && <p className="text-xs pap-doux">Pâle = {c === "valeur" ? "moins de 150 k$" : "ancienne"} · foncé = {c === "valeur" ? "750 k$ et plus" : "moins de 3 ans"}.</p>}
        </div>
      </div>
    </Plein>
  );
}

export function InstallerAppli({ ios, onPlusTard }: { ios: boolean; onPlusTard: () => void }) {
  return (
    <Plein titre="Installer l'appli" onFermer={onPlusTard} pied={<button type="button" className="pap-puce min-h-12 w-full text-sm" onClick={onPlusTard}>Continuer dans le navigateur pour l'instant</button>}>
      <div className="space-y-4 text-[17px] leading-relaxed" data-testid="installer">
        <p className="font-semibold">Sur le terrain, l'appli doit être sur l'écran d'accueil{ios ? " (obligatoire sur iPhone)" : ""}.</p>
        <p>Sinon, le téléphone peut effacer la journée téléchargée et les cognages pas encore envoyés.</p>
        {ios ? (
          <ol className="list-decimal space-y-2 pl-6">
            <li>Ouvrez cette page dans <strong>Safari</strong>.</li>
            <li>Touchez le bouton <strong>Partager</strong> (le carré avec une flèche vers le haut).</li>
            <li>Choisissez <strong>« Sur l'écran d'accueil »</strong>, puis <strong>Ajouter</strong>.</li>
            <li>Ouvrez l'appli depuis sa nouvelle icône, puis permettez la <strong>position</strong> « Lorsque l'app est active ».</li>
          </ol>
        ) : (
          <ol className="list-decimal space-y-2 pl-6">
            <li>Ouvrez le menu du navigateur (⋮).</li>
            <li>Choisissez <strong>« Installer l'application »</strong> ou <strong>« Ajouter à l'écran d'accueil »</strong>.</li>
          </ol>
        )}
      </div>
    </Plein>
  );
}

export function ResumeQuartVue({ resume, onFermer }: { resume: ResumeQuart; onFermer: () => void }) {
  const h = Math.floor(resume.minutes / 60);
  const m = resume.minutes % 60;
  const tuiles: [string, number | string][] = [["Portes", resume.portes], ["Contacts", resume.contacts], ["RDV", resume.rdv], ["Leads", resume.leads], ["Durée", `${h} h ${String(m).padStart(2, "0")}`]];
  return (
    <Plein titre="Fin du quart" onFermer={onFermer} pied={<button type="button" className="pap-bouton-principal min-h-14 w-full text-base" onClick={onFermer}>Fermer</button>}>
      <div className="grid grid-cols-2 gap-3" data-testid="resume-quart">
        {tuiles.map(([l, v]) => (
          <div key={l} className="rounded-xl border p-3 pap-bord">
            <p className="text-xs uppercase tracking-wide pap-doux">{l}</p>
            <p className="text-3xl font-bold tabular-nums">{v}</p>
          </div>
        ))}
      </div>
      {resume.aDistance > 0 && <p className="mt-4 text-sm pap-doux">{resume.aDistance} cognage{resume.aDistance > 1 ? "s" : ""} noté{resume.aDistance > 1 ? "s" : ""} « à distance » (plus de 75 m de la porte).</p>}
    </Plein>
  );
}

export function ListeRefus({ refus, onEcarter, onReessayer, onFermer }: { refus: { idClient: string; raison: string; adresse: string; statut: string }[]; onEcarter: (id: string) => void; onReessayer: (id: string) => void; onFermer: () => void }) {
  return (
    <Plein titre="Cognages refusés" onFermer={onFermer}>
      <ul className="space-y-3" data-testid="refus">
        {refus.map((r) => (
          <li key={r.idClient} className="space-y-2 rounded-xl border p-3 pap-bord">
            <p className="font-medium">{r.adresse} · {r.statut}</p>
            <p className="text-sm pap-alerte rounded px-2 py-1">{r.raison}</p>
            <div className="flex gap-2">
              <button type="button" className="pap-puce min-h-11 flex-1 text-sm" onClick={() => onReessayer(r.idClient)}>Réessayer</button>
              <button type="button" className="pap-puce min-h-11 flex-1 text-sm" onClick={() => onEcarter(r.idClient)}>Écarter</button>
            </div>
          </li>
        ))}
        {!refus.length && <p className="text-sm pap-doux">Aucun refus.</p>}
      </ul>
    </Plein>
  );
}

export function QrAccroche({ slug, porteId, onFermer }: { slug: string | null; porteId: string | null; onFermer: () => void }) {
  return (
    <Plein titre="Accroche-porte" onFermer={onFermer} pied={<button type="button" className="pap-bouton-principal min-h-14 w-full text-base" onClick={onFermer}>Porte suivante</button>}>
      <div className="flex flex-col items-center gap-3 text-center" data-testid="qr-accroche">
        <p className="text-base">Statut noté. Le client peut balayer ce QR (ou celui imprimé sur l'accroche-porte) : sa demande vous sera attribuée.</p>
        {slug ? <QrVendeur slug={slug} porteId={porteId} taille={220} actions={false} /> : <p className="text-sm pap-doux">Votre carte d'affaires n'est pas encore créée (fiche vendeur, au bureau).</p>}
      </div>
    </Plein>
  );
}

/** Un composant d'un autre chantier qui plante ne doit jamais faire tomber l'appli du terrain. */
class Protection extends Component<{ children: ReactNode; nom: string }, { erreur: boolean }> {
  state = { erreur: false };
  static getDerivedStateFromError() { return { erreur: true }; }
  render() {
    return this.state.erreur ? <p className="rounded-lg border p-4 text-sm pap-doux pap-bord">{this.props.nom} : indisponible pour l'instant.</p> : this.props.children;
  }
}

export function MesResultats({ onFermer }: { onFermer: () => void }) {
  return (
    <Plein titre="Mes résultats" onFermer={onFermer}>
      <div className="space-y-6" data-testid="mes-resultats">
        <Protection nom="Ma progression"><MaProgression rafraichirS={120} /></Protection>
        <Protection nom="Mes commissions"><MesCommissions limite={5} /></Protection>
      </div>
    </Plein>
  );
}
