"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Users, Sparkles, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createCampagne, previewAudience, genererCourrielIa, type AudienceCriteres } from "./actions";
import { CLE_SELECTION_CAMPAGNE } from "@/lib/ventes/contacts";

function descriptionSelection(sel: NonNullable<AudienceCriteres["selection"]>): string {
  const n = (t: string) => sel.filter((x) => x.type === t).length;
  return [
    n("partenaire") && `${n("partenaire")} partenaire(s) de référencement`,
    n("soustraitant") && `${n("soustraitant")} sous-traitant(s)`,
    n("rbq") && `${n("rbq")} entreprise(s) de construction (registre RBQ)`,
  ].filter(Boolean).join(" + ");
}
import { HtmlMailEditor } from "./html-mail-editor";
import { ListeCherchable } from "@/components/ui/liste-cherchable";

export function CampagneForm({ specialites, typesReferenceurs = [], nomEntreprise }: { specialites: string[]; typesReferenceurs?: string[]; nomEntreprise: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [nom, setNom] = useState("");
  const [objectif, setObjectif] = useState("");
  const [sujet, setSujet] = useState("");
  const [corps, setCorps] = useState(
    `Bonjour {prenom},\n\n…\n\nMerci de votre confiance,\nL'équipe ${nomEntreprise}`,
  );
  const [estHtml, setEstHtml] = useState(false);
  const [anciensClients, setAnciensClients] = useState(true);
  const [tousClients, setTousClients] = useState(false);
  const [sousTraitants, setSousTraitants] = useState(false);
  const [specialite, setSpecialite] = useState("");
  const [referenceurs, setReferenceurs] = useState(false);
  const [typeReferenceur, setTypeReferenceur] = useState("");
  const [avecRelance, setAvecRelance] = useState(false);
  const [relanceJours, setRelanceJours] = useState(7);
  const [relanceSujet, setRelanceSujet] = useState("");
  const [relanceCorps, setRelanceCorps] = useState("");
  const [total, setTotal] = useState<number | null>(null);
  const [but, setBut] = useState("");
  const [consignes, setConsignes] = useState("");
  const [iaEnCours, setIaEnCours] = useState(false);
  // Contacts choisis dans « Ventes & partenaires » (passés par sessionStorage, voir ventes/contacts-liste.tsx).
  const [selection, setSelection] = useState<NonNullable<AudienceCriteres["selection"]>>([]);
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("selection")) return;
    try {
      const l = JSON.parse(sessionStorage.getItem(CLE_SELECTION_CAMPAGNE) ?? "[]");
      if (Array.isArray(l) && l.length) {
        setSelection(l);
        setAnciensClients(false);
      }
    } catch {
      /* sélection illisible : audience par cases seulement */
    }
  }, []);

  const criteres: AudienceCriteres = {
    anciensClients,
    tousClients,
    sousTraitants,
    specialite: sousTraitants && specialite ? specialite : undefined,
    referenceurs,
    typeReferenceur: referenceurs && typeReferenceur ? typeReferenceur : undefined,
    selection: selection.length ? selection : undefined,
  };

  useEffect(() => {
    let annule = false;
    const t = setTimeout(async () => {
      try {
        const r = await previewAudience(criteres);
        if (!annule) setTotal(r.total);
      } catch {
        if (!annule) setTotal(null);
      }
    }, 300);
    return () => {
      annule = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anciensClients, tousClients, sousTraitants, specialite, referenceurs, typeReferenceur, selection]);

  async function rediger() {
    setIaEnCours(true);
    try {
      const parties = [
        anciensClients && !tousClients && "anciens clients (au moins un projet terminé avec nous)",
        tousClients && "tous nos clients",
        sousTraitants && `sous-traitants${specialite ? ` (${specialite})` : ""}`,
        referenceurs && `partenaires de référencement${typeReferenceur ? ` (${typeReferenceur})` : " (courtiers immobiliers)"}`,
        selection.length > 0 && descriptionSelection(selection),
      ].filter(Boolean);
      const r = await genererCourrielIa({
        nom,
        objectif,
        audience: parties.join(" + ") || "anciens clients",
        but: but || undefined,
        consignes: consignes || undefined,
      });
      if (r.ok && r.courriel) {
        setSujet(r.courriel.sujet);
        setCorps(r.courriel.corps);
        setRelanceSujet(r.courriel.relanceSujet);
        setRelanceCorps(r.courriel.relanceCorps);
        setAvecRelance(true);
        toast.success("Courriel et relance rédigés — relisez et ajustez à votre goût.");
      } else toast.error(r.error ?? "Erreur IA");
    } finally {
      setIaEnCours(false);
    }
  }

  function submit() {
    start(async () => {
      const res = await createCampagne(
        {
          nom,
          objectif: objectif || undefined,
          sujet,
          corps,
          estHtml,
          relanceJours: avecRelance ? relanceJours : undefined,
          relanceSujet: avecRelance ? relanceSujet || undefined : undefined,
          relanceCorps: avecRelance ? relanceCorps || undefined : undefined,
        },
        criteres,
      );
      if (res.ok && res.id) {
        toast.success("Campagne créée (brouillon) — vérifiez puis lancez l'envoi.");
        router.push(`/campagnes/${res.id}`);
      } else toast.error(res.error ?? "Erreur");
    });
  }

  const checkboxCls = "h-4 w-4 accent-[hsl(var(--primary))]";
  const selectCls = "h-10 rounded-md border border-input bg-background px-3 text-sm";

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6 lg:col-span-2">
        <Card>
          <CardHeader><CardTitle>Campagne</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="c-nom">Nom de la campagne *</Label>
                <Input id="c-nom" value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Relance printemps 2027" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="c-objectif">Objectif</Label>
                <Input
                  id="c-objectif"
                  value={objectif}
                  onChange={(e) => setObjectif(e.target.value)}
                  placeholder="Remplir le carnet de mai (3 soumissions)"
                />
              </div>
            </div>
            <div className="space-y-3 rounded-md border border-dashed border-primary/40 bg-primary/5 p-3">
              <div className="space-y-2">
                <Label htmlFor="c-but">But du courriel — l&apos;action que le lecteur doit poser</Label>
                <Input
                  id="c-but"
                  className="h-9"
                  list="c-buts"
                  placeholder="Ex. : demander une soumission pour le printemps"
                  value={but}
                  onChange={(e) => setBut(e.target.value)}
                />
                <datalist id="c-buts">
                  <option value="Répondre au courriel pour discuter de leur prochain projet" />
                  <option value="Prendre un rendez-vous pour une visite" />
                  <option value="Demander une soumission gratuite pour le printemps" />
                  <option value="Nous référer à un voisin ou un proche" />
                  <option value="Découvrir un nouveau service" />
                </datalist>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={rediger} disabled={iaEnCours}>
                  {iaEnCours ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {iaEnCours ? "Rédaction…" : "Rédiger avec l'IA"}
                </Button>
                <Input
                  className="h-8 flex-1"
                  placeholder="Consignes (optionnel) : ex. mentionner le pavé uni, ton estival…"
                  value={consignes}
                  onChange={(e) => setConsignes(e.target.value)}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Tout le courriel (sujet, texte, appel à l&apos;action) et la relance convergent vers ce but —
                sans prix, à relire avant l&apos;envoi.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="c-sujet">Sujet du courriel *</Label>
              <Input id="c-sujet" value={sujet} onChange={(e) => setSujet(e.target.value)} placeholder={`Du nouveau chez ${nomEntreprise} 🌸`} />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="c-corps">Message *</Label>
                <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <input type="checkbox" className={checkboxCls} checked={estHtml} onChange={(e) => setEstHtml(e.target.checked)} />
                  Courriel HTML brandé (coller mon propre HTML)
                </label>
              </div>
              {estHtml ? (
                <HtmlMailEditor value={corps} onChange={setCorps} nomEntreprise={nomEntreprise} />
              ) : (
                <Textarea id="c-corps" rows={8} value={corps} onChange={(e) => setCorps(e.target.value)} />
              )}
              <p className="text-xs text-muted-foreground">
                {estHtml
                  ? "HTML utilisé tel quel (aucun reformatage). "
                  : "Chaque paragraphe devient une ligne. "}
                {"{prenom}"} et {"{nom}"} sont remplacés pour chaque destinataire. Le pied de page
                de désabonnement (loi anti-pourriel) est ajouté automatiquement. Jamais de prix par courriel.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Suivi automatique</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm">
              <input type="checkbox" className={checkboxCls} checked={avecRelance} onChange={(e) => setAvecRelance(e.target.checked)} />
              <span className="font-medium">Relancer automatiquement ceux qui n&apos;ont pas donné suite</span>
            </label>
            {avecRelance && (
              <div className="space-y-4 border-l-2 border-primary/20 pl-4">
                <div className="flex items-center gap-2 text-sm">
                  Relance
                  <Input
                    type="number"
                    min={1}
                    max={60}
                    value={relanceJours}
                    onChange={(e) => setRelanceJours(Number(e.target.value) || 7)}
                    className="h-8 w-20"
                  />
                  jours après l&apos;envoi (les exclus/désabonnés ne la reçoivent pas)
                </div>
                <div className="space-y-2">
                  <Label>Sujet de la relance (vide = même sujet)</Label>
                  <Input value={relanceSujet} onChange={(e) => setRelanceSujet(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label>Message de relance (vide = même message)</Label>
                  <Textarea rows={5} value={relanceCorps} onChange={(e) => setRelanceCorps(e.target.value)} />
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-4 w-4" /> Audience
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <label className="flex cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                className={checkboxCls}
                checked={anciensClients}
                disabled={tousClients}
                onChange={(e) => setAnciensClients(e.target.checked)}
              />
              Anciens clients (au moins un projet terminé)
            </label>
            <label className="flex cursor-pointer items-center gap-2.5">
              <input type="checkbox" className={checkboxCls} checked={tousClients} onChange={(e) => setTousClients(e.target.checked)} />
              Tous les clients
            </label>
            <label className="flex cursor-pointer items-center gap-2.5">
              <input type="checkbox" className={checkboxCls} checked={sousTraitants} onChange={(e) => setSousTraitants(e.target.checked)} />
              Sous-traitants
            </label>
            {sousTraitants && (
              <ListeCherchable className="w-full" value={specialite} onChange={setSpecialite} vide="Toutes les spécialités" options={specialites.map((s) => ({ valeur: s, libelle: s }))} />
            )}
            <label className="flex cursor-pointer items-center gap-2.5">
              <input type="checkbox" className={checkboxCls} checked={referenceurs} onChange={(e) => setReferenceurs(e.target.checked)} />
              Partenaires de référencement (courtiers…)
            </label>
            {referenceurs && (
              <select className={`${selectCls} w-full`} value={typeReferenceur} onChange={(e) => setTypeReferenceur(e.target.value)}>
                <option value="">Tous les types</option>
                {typesReferenceurs.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            )}
            {selection.length > 0 && (
              <div className="flex items-center justify-between gap-2 rounded-md border border-primary/30 bg-primary/5 p-3" data-selection-ventes>
                <span>
                  <strong>{selection.length}</strong> contact(s) choisi(s) dans Ventes &amp; partenaires
                  <span className="block text-xs text-muted-foreground">{descriptionSelection(selection)}</span>
                </span>
                <Button type="button" size="sm" variant="ghost" onClick={() => setSelection([])}>Retirer</Button>
              </div>
            )}
            <div className="rounded-md border bg-muted/50 p-3 text-center">
              <p className="text-2xl font-bold tabular-nums">{total ?? "…"}</p>
              <p className="text-xs text-muted-foreground">
                destinataires avec courriel (désabonnés exclus, doublons retirés)
              </p>
            </div>
          </CardContent>
        </Card>

        <Button
          className="w-full"
          disabled={pending || !nom.trim() || !sujet.trim() || !corps.trim() || !total}
          onClick={submit}
        >
          {pending ? "Création…" : "Créer la campagne (brouillon)"}
        </Button>
        <p className="text-xs text-muted-foreground">
          Rien ne part tout de suite : vous vérifiez la liste des destinataires,
          puis vous lancez l&apos;envoi depuis la page de la campagne.
        </p>
      </div>
    </div>
  );
}
