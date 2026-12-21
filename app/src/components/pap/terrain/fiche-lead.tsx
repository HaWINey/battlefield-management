"use client";
/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §7 règle 1, §8 Loi 25, T2.5, T2.6) — fiche lead rapide plein écran, puis RDV.
 * 1. Prénom, nom, téléphone (clavier tel), courriel, type de travaux (Terrassement présélectionné), qualification
 *    terrassement (propriétaire, projet, échéance, budget en fourchettes), photo du terrain.
 * 2. Avis de la Loi 25 LU au client + case de consentement horodatée (obligatoire).
 * 3. pap.terrain.creerLead → doublon montré clairement (« Ce client existe déjà : … »).
 * 4. « RDV pris » : créneaux de l'estimateur (pap.terrain.creneaux) en gros boutons, réservation, « Texto envoyé ».
 * Le cognage (Intéressé / RDV pris) est envoyé par l'appelant, par la file, à la fin (`onFini`).
 */
import { useMemo, useState } from "react";
import { IconeType } from "@/components/leads/pastille-type";
import type { ApiTerrain, CreneauPap, DoublonLead } from "./api-terrain";
import { HorsLigne } from "./api-terrain";
import { BUDGETS, ECHEANCES, PROJETS_TERRASSEMENT } from "./textes";

export interface CategorieVue { code: string; libelle: string; couleur: string; icone: string | null }

interface Props {
  api: ApiTerrain;
  /** Id de la Porte (réelle) : obtenu par l'appelant (porte créée au 1er cognage si besoin). */
  obtenirPorteId: () => Promise<string>;
  adresse: string;
  rdvDemande: boolean;
  categories: CategorieVue[];
  avis: string;
  enLigne: boolean;
  onFini: (r: { leadId: string | null; rdv: boolean; garderStatutSeulement?: boolean }) => void;
  onAnnuler: () => void;
}

type Etape = "fiche" | "doublon" | "creneaux" | "confirme";

const libellePar: Record<DoublonLead["par"], string> = { telephone: "même téléphone", courriel: "même courriel", adresse: "même adresse" };

function Choix<T extends string>({ valeurs, valeur, onChange }: { valeurs: readonly T[]; valeur: T | null; onChange: (v: T | null) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {valeurs.map((v) => (
        <button key={v} type="button" onClick={() => onChange(valeur === v ? null : v)} className={`pap-puce min-h-11 px-3 text-sm ${valeur === v ? "pap-puce-active" : ""}`}>{v}</button>
      ))}
    </div>
  );
}

export function FicheLeadRapide({ api, obtenirPorteId, adresse, rdvDemande, categories, avis, enLigne, onFini, onAnnuler }: Props) {
  const [prenom, setPrenom] = useState("");
  const [nom, setNom] = useState("");
  const [tel, setTel] = useState("");
  const [courriel, setCourriel] = useState("");
  const [categorie, setCategorie] = useState<string>(categories.find((c) => c.code === "TERRASSEMENT")?.code ?? categories[0]?.code ?? "TERRASSEMENT");
  const [proprio, setProprio] = useState<"Oui" | "Non" | null>(null);
  const [projet, setProjet] = useState<(typeof PROJETS_TERRASSEMENT)[number] | null>(null);
  const [projetLibre, setProjetLibre] = useState("");
  const [echeance, setEcheance] = useState<(typeof ECHEANCES)[number] | null>(null);
  const [budget, setBudget] = useState<(typeof BUDGETS)[number] | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [consentLe, setConsentLe] = useState<string | null>(null);
  const [etape, setEtape] = useState<Etape>("fiche");
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);
  const [lead, setLead] = useState<{ id: string; nouveau: boolean; doublon: DoublonLead | null; avertissement: string | null } | null>(null);
  const [creneaux, setCreneaux] = useState<CreneauPap[] | null>(null);
  const [rdv, setRdv] = useState<{ debut: string; texto: "envoye" | "reporte" | "aucun"; libelle: string } | null>(null);
  const terrassement = categorie === "TERRASSEMENT";

  const chiffres = tel.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  const courrielOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(courriel.trim());
  const valide = nom.trim().length > 0 && (chiffres.length === 10 || courrielOk) && !!consentLe;
  const manque = useMemo(() => [!nom.trim() && "le nom", chiffres.length !== 10 && !courrielOk && "un téléphone (10 chiffres) ou un courriel", !consentLe && "le consentement (Loi 25)"].filter(Boolean) as string[], [nom, chiffres, courrielOk, consentLe]);

  const chargerCreneaux = async (leadId: string) => {
    setOccupe(true);
    setErreur(null);
    try {
      const r = await api.creneaux(leadId);
      if (!r.ok) throw new Error(r.error);
      setCreneaux(r.creneaux);
      setEtape("creneaux");
    } catch (e) {
      setErreur(e instanceof HorsLigne ? "Hors ligne : les créneaux demandent le réseau. Le lead est créé ; le bureau fixera le RDV." : (e as Error).message);
      setEtape("creneaux");
      setCreneaux([]);
    } finally {
      setOccupe(false);
    }
  };

  const envoyer = async () => {
    if (!valide || occupe) return;
    setOccupe(true);
    setErreur(null);
    try {
      const porteId = await obtenirPorteId();
      const r = await api.creerLead({
        porteId,
        prenom: prenom.trim() || null,
        nom: nom.trim(),
        telephone: chiffres.length === 10 ? chiffres : null,
        courriel: courrielOk ? courriel.trim() : null,
        categorieCode: categorie,
        qualification: terrassement
          ? { proprietaire: proprio === null ? null : proprio === "Oui", projet: [projet, projetLibre.trim()].filter(Boolean).join(" : ") || null, echeance, budget }
          : { proprietaire: proprio === null ? null : proprio === "Oui", projet: projetLibre.trim() || null },
        consentementLe: consentLe!,
      });
      if (!r.ok) throw new Error(r.error);
      setLead(r);
      if (photo) {
        const p = await api.envoyerPhoto(r.id, photo, photo.name || "terrain.jpg");
        if (!p.ok) setErreur(`Photo non envoyée : ${p.error}`);
      }
      if (r.doublon || !r.nouveau) { setEtape("doublon"); return; }
      if (rdvDemande) await chargerCreneaux(r.id);
      else setEtape("confirme");
    } catch (e) {
      setErreur(e instanceof HorsLigne ? "Hors ligne : la fiche lead demande le réseau." : (e as Error).message);
    } finally {
      setOccupe(false);
    }
  };

  const reserver = async (c: CreneauPap) => {
    if (!lead || occupe) return;
    setOccupe(true);
    setErreur(null);
    try {
      const porteId = await obtenirPorteId();
      const r = await api.reserverRdv({ leadId: lead.id, debut: c.debut, estimateurId: c.estimateurId, porteId });
      if (!r.ok) throw new Error(r.error);
      setRdv({ debut: r.debut, texto: r.texto, libelle: c.libelle });
      setEtape("confirme");
    } catch (e) {
      setErreur(e instanceof HorsLigne ? "Hors ligne : réessayez dès que le réseau revient." : (e as Error).message);
    } finally {
      setOccupe(false);
    }
  };

  const titre = etape === "creneaux" ? "Choisir le rendez-vous" : etape === "confirme" ? "C'est fait" : rdvDemande ? "RDV pris : fiche du client" : "Intéressé : fiche du client";

  return (
    <div className="pap-panneau fixed inset-0 z-40 flex flex-col" role="dialog" aria-label={titre} data-testid="fiche-lead" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <header className="flex shrink-0 items-center gap-2 border-b px-4 py-2 pap-bord">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg font-semibold">{titre}</h2>
          <p className="truncate text-sm pap-doux">{adresse}</p>
        </div>
        {etape !== "confirme" && <button type="button" onClick={onAnnuler} className="pap-bouton-rond h-11 px-3 text-sm">Annuler</button>}
      </header>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {!enLigne && etape === "fiche" && (
          <div className="space-y-2 rounded-lg px-3 py-2 text-sm pap-avis">
            <p>Hors ligne : la fiche lead et le RDV demandent le réseau.</p>
            <button type="button" className="pap-puce min-h-11 px-3 font-medium" onClick={() => onFini({ leadId: null, rdv: false, garderStatutSeulement: true })}>Garder seulement le statut « Intéressé »</button>
          </div>
        )}

        {etape === "fiche" && (
          <>
            <section className="grid grid-cols-2 gap-3">
              <label className="space-y-1 text-sm">Prénom<input value={prenom} onChange={(e) => setPrenom(e.target.value)} autoComplete="off" autoCapitalize="words" className="pap-champ w-full" /></label>
              <label className="space-y-1 text-sm">Nom *<input value={nom} onChange={(e) => setNom(e.target.value)} autoComplete="off" autoCapitalize="words" className="pap-champ w-full" required /></label>
              <label className="col-span-2 space-y-1 text-sm">Téléphone<input value={tel} onChange={(e) => setTel(e.target.value)} type="tel" inputMode="tel" autoComplete="off" placeholder="418 555-1234" className="pap-champ w-full" /></label>
              <label className="col-span-2 space-y-1 text-sm">Courriel<input value={courriel} onChange={(e) => setCourriel(e.target.value)} type="email" inputMode="email" autoCapitalize="none" autoComplete="off" className="pap-champ w-full" /></label>
            </section>

            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide pap-doux">Type de travaux</h3>
              <div className="flex flex-wrap gap-2">
                {categories.map((c) => (
                  <button key={c.code} type="button" onClick={() => setCategorie(c.code)} className={`pap-puce flex min-h-11 items-center gap-1.5 px-3 text-sm ${categorie === c.code ? "pap-puce-active" : ""}`} style={{ borderColor: categorie === c.code ? c.couleur : undefined }}>
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full text-white" style={{ background: c.couleur }}><IconeType icone={c.icone} className="h-3 w-3" /></span>
                    {c.libelle}
                  </button>
                ))}
              </div>
            </section>

            <section className="space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide pap-doux">Qualification</h3>
              <div className="space-y-1"><p className="text-sm">Propriétaire ?</p><Choix valeurs={["Oui", "Non"] as const} valeur={proprio} onChange={setProprio} /></div>
              {terrassement && <div className="space-y-1"><p className="text-sm">Quel projet ?</p><Choix valeurs={PROJETS_TERRASSEMENT} valeur={projet} onChange={setProjet} /></div>}
              <input value={projetLibre} onChange={(e) => setProjetLibre(e.target.value.slice(0, 300))} placeholder="Le projet en quelques mots (facultatif)" className="pap-champ w-full" />
              {terrassement && <div className="space-y-1"><p className="text-sm">Échéance ?</p><Choix valeurs={ECHEANCES} valeur={echeance} onChange={setEcheance} /></div>}
              {terrassement && <div className="space-y-1"><p className="text-sm">Budget approximatif ?</p><Choix valeurs={BUDGETS} valeur={budget} onChange={setBudget} /></div>}
              <label className="pap-puce inline-flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium">
                {photo ? `Photo du terrain : ${Math.round(photo.size / 1024)} ko ✓` : "Photo du terrain"}
                <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
              </label>
            </section>

            <section className="space-y-2 rounded-xl border-2 p-3 pap-bord" data-testid="avis-loi25">
              <h3 className="text-sm font-semibold">À lire au client (Loi 25)</h3>
              <p className="whitespace-pre-line text-base leading-snug">{avis}</p>
              <label className="flex min-h-12 items-center gap-3 text-base font-medium">
                <input type="checkbox" className="h-6 w-6" checked={!!consentLe} onChange={(e) => setConsentLe(e.target.checked ? new Date().toISOString() : null)} />
                Le client a entendu l'avis et accepte
              </label>
              {consentLe && <p className="text-xs pap-doux">Consentement noté à {new Date(consentLe).toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit" })}.</p>}
            </section>
          </>
        )}

        {etape === "doublon" && lead && (
          <div className="space-y-3" data-testid="doublon">
            <p className="rounded-xl px-4 py-3 text-base font-medium pap-avis">
              Ce client existe déjà : {lead.doublon?.titre ?? "dossier actif"}{lead.doublon ? ` (${lead.doublon.type === "CLIENT" ? "client" : "lead"}, ${libellePar[lead.doublon.par]})` : ""}.
            </p>
            {lead.avertissement && <p className="text-sm">{lead.avertissement}</p>}
            {rdvDemande && lead.doublon?.type === "CLIENT" && lead.nouveau ? (
              <button type="button" className="pap-bouton-principal min-h-14 w-full text-base" onClick={() => chargerCreneaux(lead.id)} disabled={occupe}>Continuer vers le RDV</button>
            ) : (
              <p className="text-sm pap-doux">Aucun nouveau lead : le responsable du dossier est averti.</p>
            )}
          </div>
        )}

        {etape === "creneaux" && (
          <div className="space-y-2" data-testid="creneaux">
            {creneaux === null && <p className="text-sm pap-doux">Recherche des créneaux…</p>}
            {creneaux?.length === 0 && !erreur && <p className="text-sm">Aucun créneau libre : le bureau rappellera le client.</p>}
            {creneaux?.map((c) => (
              <button key={c.debut + c.estimateurId} type="button" disabled={occupe} onClick={() => reserver(c)} className="pap-puce flex min-h-14 w-full flex-col items-start justify-center px-4 text-left">
                <span className="text-base font-semibold">{c.libelle}</span>
                <span className="text-xs pap-doux">avec {c.estimateur}</span>
              </button>
            ))}
          </div>
        )}

        {etape === "confirme" && (
          <div className="space-y-3 text-center" data-testid="confirmation">
            <p className="text-4xl">✓</p>
            {rdv ? (
              <>
                <p className="text-lg font-semibold">RDV le {rdv.libelle}</p>
                <p className="text-base">{rdv.texto === "envoye" ? "Texto envoyé au client." : rdv.texto === "reporte" ? "Le texto de confirmation partira demain matin (heures de silence)." : "Aucun texto (pas de téléphone) : remettez la carte au client."}</p>
              </>
            ) : (
              <p className="text-lg font-semibold">Lead créé : le bureau fera le suivi.</p>
            )}
          </div>
        )}

        {erreur && <p className="rounded-lg px-3 py-2 text-sm pap-alerte" role="alert">{erreur}</p>}
      </div>

      <footer className="shrink-0 border-t px-4 pt-2 pap-bord" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
        {etape === "fiche" && (
          <>
            {!valide && <p className="pb-1 text-xs pap-doux">Il manque : {manque.join(", ")}.</p>}
            <button type="button" disabled={!valide || occupe || !enLigne} onClick={envoyer} className="pap-bouton-principal min-h-14 w-full text-base">
              {occupe ? "Envoi…" : rdvDemande ? "Créer le lead et choisir le RDV" : "Créer le lead"}
            </button>
          </>
        )}
        {etape === "creneaux" && <button type="button" className="pap-puce min-h-14 w-full text-base" onClick={() => onFini({ leadId: lead?.id ?? null, rdv: false })}>Pas de RDV maintenant</button>}
        {(etape === "confirme" || etape === "doublon") && (
          <button type="button" className="pap-bouton-principal min-h-14 w-full text-base" onClick={() => onFini({ leadId: lead?.id ?? null, rdv: !!rdv })}>Porte suivante</button>
        )}
      </footer>
    </div>
  );
}
