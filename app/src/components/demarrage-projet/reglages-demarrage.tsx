"use client";

/**
 * Module 16 — Réglages → Entreprise : carte « Démarrage de projet » (délai, marge d'achat, courriel de confirmation,
 * calendrier) et gabarits des tâches administratives. Enregistrement propre (bouton de la carte), hors de la barre
 * « Enregistrer tout » des réglages de l'entreprise.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { enregistrerGabarit, reglerDemarrage } from "@/app/(app)/projets/demarrage-actions";
import type { GabaritConfirmation } from "@/lib/projects/courriel-confirmation";
import type { ItemGabarit } from "@/lib/projects/plan";
import { LIBELLE_TYPE_SOUMISSION } from "@/lib/soumission-types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CLASSE_SELECT } from "./choix";
import { LIBELLE_ANCRAGE, erreurDe } from "./libelles";

export interface ValeursDemarrage {
  delai: number;
  marge: number;
  mode: string;
  vacances: boolean;
  /** Programme du lendemain publié chaque soir dans le chat de chaque chantier. */
  programmeAuto?: boolean;
  fermetures: { debut: string; fin: string; nom?: string }[];
  gabarit: GabaritConfirmation;
}

const MODES_COURRIEL: { valeur: string; libelle: string; aide: string }[] = [
  { valeur: "AUTO", libelle: "Automatique", aide: "Le courriel part tout seul dès que le client signe (c'est sa signature qui le déclenche)." },
  { valeur: "APPROBATION", libelle: "Après approbation", aide: "À la signature, une demande est créée ; le courriel part quand elle est approuvée (Réglages → Approbations)." },
  { valeur: "DESACTIVE", libelle: "Désactivé", aide: "Aucun courriel de confirmation ; « Renvoyer » reste possible depuis le projet, après approbation." },
];

const TYPES = Object.keys(LIBELLE_TYPE_SOUMISSION) as (keyof typeof LIBELLE_TYPE_SOUMISSION)[];

export function CarteReglagesDemarrage({ valeurs, defaut }: { valeurs: ValeursDemarrage; defaut: Required<GabaritConfirmation> }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [delai, setDelai] = useState(String(valeurs.delai));
  const [marge, setMarge] = useState(String(valeurs.marge));
  const [mode, setMode] = useState(valeurs.mode);
  const [vacances, setVacances] = useState(valeurs.vacances);
  const [programmeAuto, setProgrammeAuto] = useState(valeurs.programmeAuto !== false);
  const [fermetures, setFermetures] = useState(valeurs.fermetures.map((f) => ({ debut: f.debut, fin: f.fin, nom: f.nom ?? "" })));
  const [sujet, setSujet] = useState(valeurs.gabarit.sujet ?? "");
  const [intro, setIntro] = useState(valeurs.gabarit.intro ?? "");
  const [fin, setFin] = useState(valeurs.gabarit.fin ?? "");
  const [preparer, setPreparer] = useState<Record<string, string>>(Object.fromEntries(TYPES.map((t) => [t, (valeurs.gabarit.preparer?.[t] ?? []).join("\n")])));
  const [erreur, setErreur] = useState<string | null>(null);

  const enregistrer = () =>
    demarrer(async () => {
      setErreur(null);
      const d = Number(delai), m = Number(marge);
      if (!Number.isInteger(d) || d < 0 || d > 120) return void setErreur("Délai par défaut : un nombre entier de 0 à 120 jours ouvrables.");
      if (!Number.isInteger(m) || m < 0 || m > 30) return void setErreur("Marge d'achat : un nombre entier de 0 à 30 jours ouvrables.");
      const ferm = fermetures.filter((f) => f.debut || f.fin || f.nom.trim());
      for (const f of ferm) {
        if (!f.debut || !f.fin) return void setErreur("Chaque fermeture a une date de début et une date de fin.");
        if (f.fin < f.debut) return void setErreur(`Fermeture « ${f.nom || f.debut} » : la fin est avant le début.`);
      }
      const prep: Record<string, string[]> = {};
      for (const t of TYPES) {
        const l = (preparer[t] ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
        if (l.length) prep[t] = l;
      }
      const gabarit: GabaritConfirmation = {
        ...(sujet.trim() ? { sujet: sujet.trim() } : {}),
        ...(intro.trim() ? { intro: intro.trim() } : {}),
        ...(fin.trim() ? { fin: fin.trim() } : {}),
        ...(Object.keys(prep).length ? { preparer: prep } : {}),
      };
      const r = await reglerDemarrage({
        delaiDebutDefautJoursOuvrables: d,
        margeAchatJoursOuvrables: m,
        courrielConfirmationMode: mode,
        calendrierVacancesConstruction: vacances,
        programmeEmployesAuto: programmeAuto,
        calendrierFermetures: ferm.length ? ferm.map((f) => ({ debut: f.debut, fin: f.fin, ...(f.nom.trim() ? { nom: f.nom.trim() } : {}) })) : null,
        courrielConfirmationGabarit: Object.keys(gabarit).length ? gabarit : null,
      });
      const e = erreurDe(r);
      if (e) return void setErreur(e);
      toast.success("Réglages du démarrage de projet enregistrés.");
      router.refresh();
    });

  return (
    <section className="space-y-4 rounded-lg border p-4" data-reglages-demarrage>
      <div>
        <h2 className="text-base font-medium">Démarrage de projet</h2>
        <p className="text-sm text-muted-foreground">À la signature d&apos;une soumission : plan du projet (tâches datées, liste d&apos;achat, équipement, tâches administratives) et courriel de confirmation au client.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="dem-delai">Délai de début par défaut (jours ouvrables après la signature)</Label>
          <Input id="dem-delai" type="number" min={0} max={120} value={delai} onChange={(e) => setDelai(e.target.value)} />
          <p className="text-xs text-muted-foreground">Sans date convenue, le début est le premier créneau libre du responsable après ce délai (date « à confirmer »).</p>
        </div>
        <div className="space-y-1">
          <Label htmlFor="dem-marge">Marge d&apos;achat (jours ouvrables)</Label>
          <Input id="dem-marge" type="number" min={0} max={30} value={marge} onChange={(e) => setMarge(e.target.value)} />
          <p className="text-xs text-muted-foreground">« Commander au plus tard » = date requise − délai de livraison du fournisseur − cette marge.</p>
        </div>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Courriel de confirmation au client</legend>
        {MODES_COURRIEL.map((m) => (
          <label key={m.valeur} className="flex items-start gap-2 text-sm">
            <input type="radio" name="dem-mode" className="mt-1" checked={mode === m.valeur} onChange={() => setMode(m.valeur)} />
            <span><span className="font-medium">{m.libelle}</span> — <span className="text-muted-foreground">{m.aide}</span></span>
          </label>
        ))}
        <p className="rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
          Conseil : activez le <strong>dépôt automatique Interac</strong> sur le courriel qui reçoit les virements. Le client n&apos;a alors aucune question ni réponse secrète à saisir, et le courriel n&apos;a pas à transmettre de réponse secrète.
        </p>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Programme de l&apos;équipe</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={programmeAuto} onChange={(e) => setProgrammeAuto(e.target.checked)} />
          Publier chaque soir le programme du lendemain dans le chat de chaque chantier
        </label>
        <p className="text-xs text-muted-foreground">Décoché : le programme part seulement quand on clique « Publier » sur la fiche du projet. Les textos aux sous-traitants passent toujours par une approbation.</p>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Calendrier des chantiers</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={vacances} onChange={(e) => setVacances(e.target.checked)} />
          Vacances de la construction non travaillées (été et Fêtes)
        </label>
        <p className="text-xs text-muted-foreground">Fins de semaine et jours fériés du Québec sont toujours exclus. Fermetures propres à l&apos;entreprise :</p>
        {fermetures.map((f, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2 sm:grid-cols-[9.5rem_9.5rem_1fr_auto]">
            <Input type="date" aria-label="Début de la fermeture" value={f.debut} onChange={(e) => setFermetures((l) => l.map((x, j) => (j === i ? { ...x, debut: e.target.value } : x)))} />
            <Input type="date" aria-label="Fin de la fermeture" value={f.fin} onChange={(e) => setFermetures((l) => l.map((x, j) => (j === i ? { ...x, fin: e.target.value } : x)))} />
            <Input aria-label="Nom de la fermeture" placeholder="Nom (ex. Inventaire)" className="col-span-2 sm:col-span-1" value={f.nom} onChange={(e) => setFermetures((l) => l.map((x, j) => (j === i ? { ...x, nom: e.target.value } : x)))} />
            <Button type="button" size="icon" variant="ghost" aria-label="Retirer la fermeture" className="row-start-1 col-start-3 sm:row-auto sm:col-auto" onClick={() => setFermetures((l) => l.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
        <Button type="button" size="sm" variant="outline" onClick={() => setFermetures((l) => [...l, { debut: "", fin: "", nom: "" }])}><Plus className="h-4 w-4" /> Ajouter une fermeture</Button>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-medium">Textes du courriel de confirmation</legend>
        <p className="text-xs text-muted-foreground">Vide = texte par défaut (affiché en gris). Variables : {"{prenom}"}, {"{projet}"}, {"{numero}"}, {"{entreprise}"}. Le montant, le dépôt et les façons de payer sont ajoutés automatiquement.</p>
        <div className="space-y-1">
          <Label htmlFor="dem-sujet" className="text-xs">Sujet</Label>
          <Input id="dem-sujet" value={sujet} onChange={(e) => setSujet(e.target.value)} placeholder={defaut.sujet} maxLength={2000} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="dem-intro" className="text-xs">Introduction</Label>
          <Textarea id="dem-intro" rows={3} value={intro} onChange={(e) => setIntro(e.target.value)} placeholder={defaut.intro} maxLength={2000} />
        </div>
        {TYPES.map((t) => (
          <div key={t} className="space-y-1">
            <Label htmlFor={`dem-prep-${t}`} className="text-xs">« Ce que vous devez préparer » — {LIBELLE_TYPE_SOUMISSION[t]} (une ligne par point)</Label>
            <Textarea id={`dem-prep-${t}`} rows={4} value={preparer[t] ?? ""} onChange={(e) => setPreparer((x) => ({ ...x, [t]: e.target.value }))} placeholder={(defaut.preparer[t] ?? []).join("\n")} />
          </div>
        ))}
        <div className="space-y-1">
          <Label htmlFor="dem-fin" className="text-xs">Formule de fin</Label>
          <Input id="dem-fin" value={fin} onChange={(e) => setFin(e.target.value)} placeholder={defaut.fin} maxLength={2000} />
        </div>
      </fieldset>

      {erreur && <p className="text-sm text-destructive" role="alert">{erreur}</p>}
      <Button onClick={enregistrer} disabled={enCours} data-enregistrer-demarrage>{enCours && <Loader2 className="h-4 w-4 animate-spin" />}Enregistrer le démarrage de projet</Button>
    </section>
  );
}

// ── Gabarits des tâches administratives ───────────────────────────────────────────────────────────────────────

export interface GabaritAffiche {
  id: string | null;
  nom: string;
  typeSoumission: string | null;
  actif: boolean;
  items: ItemGabarit[];
}

const ITEM_VIDE: ItemGabarit = { titre: "", type: "TODO", ancrage: "DEBUT", decalageJoursOuvrables: 0 };

export function GabaritsDemarrage({ gabarits, depart }: { gabarits: GabaritAffiche[]; /** Gabarits de départ (aucun gabarit en base). */ depart: GabaritAffiche[] }) {
  const [nouveau, setNouveau] = useState<GabaritAffiche | null>(null);
  return (
    <section className="space-y-3 rounded-lg border p-4" data-gabarits-demarrage>
      <div>
        <h2 className="text-base font-medium">Tâches administratives du démarrage</h2>
        <p className="text-sm text-muted-foreground">
          Gabarits appliqués à la génération du plan selon le type de soumission. Chaque item devient une tâche (ou un jalon) datée en jours ouvrables par rapport à la signature, au début ou à la fin des travaux.
        </p>
      </div>
      {gabarits.length === 0 ? (
        <GabaritsDepart depart={depart} />
      ) : (
        <>
          {gabarits.map((g) => <EditeurGabarit key={g.id} g={g} />)}
          {nouveau ? (
            <EditeurGabarit g={nouveau} ouvert onFin={() => setNouveau(null)} />
          ) : (
            <Button size="sm" variant="outline" onClick={() => setNouveau({ id: null, nom: "", typeSoumission: null, actif: true, items: [{ ...ITEM_VIDE }] })}><Plus className="h-4 w-4" /> Nouveau gabarit</Button>
          )}
        </>
      )}
    </section>
  );
}

/**
 * Aucun gabarit en base : les gabarits de départ s'appliquent (créés à la première génération d'un plan). Pour les
 * modifier, on les enregistre TOUS d'un coup (en créer un seul empêcherait la création des autres).
 */
function GabaritsDepart({ depart }: { depart: GabaritAffiche[] }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const creer = () =>
    demarrer(async () => {
      for (const g of depart) {
        const e = erreurDe(await enregistrerGabarit({ nom: g.nom, typeSoumission: g.typeSoumission, actif: true, items: g.items }));
        if (e) return void toast.error(`${g.nom} : ${e}`);
      }
      toast.success("Gabarits de départ enregistrés : vous pouvez maintenant les modifier.");
      router.refresh();
    });
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">Aucun gabarit enregistré : ces gabarits de départ s&apos;appliquent (ils seront créés à la première génération d&apos;un plan).</p>
      {depart.map((g) => (
        <details key={g.nom} className="rounded-md border">
          <summary className="cursor-pointer px-3 py-2 text-sm">
            <span className="font-medium">{g.nom}</span>{" "}
            <span className="text-xs text-muted-foreground">{g.typeSoumission ? LIBELLE_TYPE_SOUMISSION[g.typeSoumission as keyof typeof LIBELLE_TYPE_SOUMISSION] ?? g.typeSoumission : "Tous les types"} · {g.items.length} items</span>
          </summary>
          <ul className="space-y-0.5 border-t px-3 py-2 text-sm">
            {g.items.map((it, i) => (
              <li key={i}>
                {it.titre}{" "}
                <span className="text-xs text-muted-foreground">
                  ({it.type === "JALON" ? "jalon, " : ""}{LIBELLE_ANCRAGE[it.ancrage]?.toLowerCase()} {it.decalageJoursOuvrables >= 0 ? "+" : ""}{it.decalageJoursOuvrables} j ouvr.{it.condition ? ` · si ${it.condition}` : ""})
                </span>
              </li>
            ))}
          </ul>
        </details>
      ))}
      <Button size="sm" variant="outline" onClick={creer} disabled={enCours}>{enCours && <Loader2 className="h-4 w-4 animate-spin" />}Enregistrer les gabarits de départ pour les modifier</Button>
    </div>
  );
}

function EditeurGabarit({ g, ouvert = false, onFin }: { g: GabaritAffiche; ouvert?: boolean; onFin?: () => void }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [nom, setNom] = useState(g.nom);
  const [type, setType] = useState(g.typeSoumission ?? "");
  const [actif, setActif] = useState(g.actif);
  const [items, setItems] = useState<ItemGabarit[]>(g.items.length ? g.items : [{ ...ITEM_VIDE }]);
  const [erreur, setErreur] = useState<string | null>(null);
  const maj = (i: number, champ: Partial<ItemGabarit>) => setItems((l) => l.map((x, j) => (j === i ? { ...x, ...champ } : x)));

  const enregistrer = (override?: { actif: boolean }) =>
    demarrer(async () => {
      setErreur(null);
      if (!nom.trim()) return void setErreur("Nom du gabarit requis.");
      const propres = items.filter((x) => x.titre.trim()).map((x) => ({ ...x, titre: x.titre.trim(), condition: x.condition?.trim() || undefined, description: x.description?.trim() || undefined }));
      if (!propres.length) return void setErreur("Au moins un item avec un titre.");
      const r = await enregistrerGabarit({ ...(g.id ? { id: g.id } : {}), nom: nom.trim(), typeSoumission: type || null, actif: override?.actif ?? actif, items: propres });
      const e = erreurDe(r);
      if (e) return void setErreur(e);
      if (override) setActif(override.actif);
      toast.success(g.id ? "Gabarit enregistré." : "Gabarit créé.");
      onFin?.();
      router.refresh();
    });

  return (
    <details className="rounded-md border" open={ouvert}>
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-3 py-2 text-sm">
        <span className="font-medium">{g.nom || "Nouveau gabarit"}</span>
        <span className="text-xs text-muted-foreground">{g.typeSoumission ? LIBELLE_TYPE_SOUMISSION[g.typeSoumission as keyof typeof LIBELLE_TYPE_SOUMISSION] ?? g.typeSoumission : "Tous les types"} · {g.items.length} item{g.items.length > 1 ? "s" : ""}</span>
        {!g.id ? <Badge variant="outline">{g.nom ? "de départ" : "nouveau"}</Badge> : actif ? <Badge variant="success">actif</Badge> : <Badge variant="muted">désactivé</Badge>}
      </summary>
      <div className="space-y-3 border-t p-3">
        <div className="grid gap-3 sm:grid-cols-[1fr_14rem_auto] sm:items-end">
          <div className="space-y-1">
            <Label className="text-xs">Nom</Label>
            <Input value={nom} onChange={(e) => setNom(e.target.value)} maxLength={120} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Type de soumission</Label>
            <select className={CLASSE_SELECT} value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Tous les types</option>
              {TYPES.map((t) => <option key={t} value={t}>{LIBELLE_TYPE_SOUMISSION[t]}</option>)}
            </select>
          </div>
          <label className="flex h-10 items-center gap-2 text-sm">
            <input type="checkbox" checked={actif} onChange={(e) => setActif(e.target.checked)} /> Actif
          </label>
        </div>

        <div className="space-y-2">
          {items.map((it, i) => (
            <div key={i} className="grid gap-2 rounded-md bg-muted/30 p-2 sm:grid-cols-[1fr_7rem_10rem_6rem_auto]">
              <Input aria-label="Titre" placeholder="Titre de la tâche" value={it.titre} onChange={(e) => maj(i, { titre: e.target.value })} maxLength={200} />
              <select aria-label="Type" className={CLASSE_SELECT} value={it.type} onChange={(e) => maj(i, { type: e.target.value === "JALON" ? "JALON" : "TODO" })}>
                <option value="TODO">Tâche</option>
                <option value="JALON">Jalon</option>
              </select>
              <select aria-label="Ancrage" className={CLASSE_SELECT} value={it.ancrage} onChange={(e) => maj(i, { ancrage: e.target.value as ItemGabarit["ancrage"] })}>
                {Object.entries(LIBELLE_ANCRAGE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <Input aria-label="Décalage en jours ouvrables" type="number" min={-60} max={60} title="Jours ouvrables par rapport à l'ancrage (négatif = avant)" value={String(it.decalageJoursOuvrables)} onChange={(e) => maj(i, { decalageJoursOuvrables: Math.trunc(Number(e.target.value) || 0) })} />
              <Button type="button" size="icon" variant="ghost" aria-label="Retirer l'item" onClick={() => setItems((l) => l.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
              <Input aria-label="Condition" className="sm:col-span-2" placeholder="Condition (facultative), ex. typeSoumission == 'EXTERIEUR'" value={it.condition ?? ""} onChange={(e) => maj(i, { condition: e.target.value })} maxLength={200} />
              <Input aria-label="Description" className="sm:col-span-3" placeholder="Description (facultative)" value={it.description ?? ""} onChange={(e) => maj(i, { description: e.target.value })} maxLength={1000} />
            </div>
          ))}
          <Button type="button" size="sm" variant="ghost" onClick={() => setItems((l) => [...l, { ...ITEM_VIDE }])}><Plus className="h-4 w-4" /> Ajouter un item</Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Décalage en jours ouvrables (−3 = trois jours ouvrables avant). Conditions possibles : typeSoumission == &apos;EXTERIEUR&apos;, aLocation, aSousTraitance, aLivraison, aMateriaux, dateAConfirmer, reliées par &amp;&amp; ou ||, « ! » pour la négation.
        </p>
        {erreur && <p className="text-sm text-destructive" role="alert">{erreur}</p>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => enregistrer()} disabled={enCours}>{enCours && <Loader2 className="h-4 w-4 animate-spin" />}{g.id ? "Enregistrer" : "Créer le gabarit"}</Button>
          {g.id && (
            <Button size="sm" variant="outline" onClick={() => enregistrer({ actif: !actif })} disabled={enCours}>{actif ? "Désactiver" : "Activer"}</Button>
          )}
          {onFin && <Button size="sm" variant="ghost" onClick={onFin} disabled={enCours}>Annuler</Button>}
        </div>
      </div>
    </details>
  );
}
