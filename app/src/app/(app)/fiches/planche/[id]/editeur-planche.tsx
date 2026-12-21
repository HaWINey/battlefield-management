"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Save, Sparkles, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AMBIANCES, GAMMES_PLANCHE, NOM_GAMME_PLANCHE, appliquerAmbiance, elementsDePiece, normaliserElements,
  type ElementPlanche, type GammePlanche,
} from "@/lib/materiaux/elements";
import { enregistrerPlanche, proposerPlanche } from "../../planches-actions";
import { confirmer } from "@/components/ui/confirmation";

interface Saisie { nom: string; style: string; gamme: string; notes: string; ficheId: string; elements: ElementPlanche[] }

export function EditeurPlanche({ id, piece, initiale, materiaux, fiches, lienRendu }: {
  id: string;
  piece: string;
  initiale: Saisie;
  materiaux: { code: string; nom: string; categorie: string }[];
  fiches: { id: string; nom: string }[];
  lienRendu: string | null;
}) {
  const router = useRouter();
  const defs = useMemo(() => elementsDePiece(piece), [piece]);
  const [s, setS] = useState<Saisie>(initiale);
  const [modifie, setModifie] = useState(false);
  const [consigne, setConsigne] = useState("");
  const [enregistrement, demarrerEnregistrement] = useTransition();
  const [proposition, demarrerProposition] = useTransition();

  const maj = (p: Partial<Saisie>) => { setS((x) => ({ ...x, ...p })); setModifie(true); };
  const elementDe = (cle: string) => s.elements.find((e) => e.cle === cle) ?? { cle, description: "" };
  const majElement = (cle: string, p: Partial<ElementPlanche>) => {
    const autres = s.elements.filter((e) => e.cle !== cle);
    const e = { ...elementDe(cle), ...p };
    // Ordre de la pièce conservé ; un élément vidé reste dans l'état local, il est retiré à l'enregistrement.
    maj({ elements: defs.flatMap((d) => (d.cle === cle ? [e] : autres.filter((x) => x.cle === d.cle))) });
  };

  const ambiance = async (cle: string) => {
    const a = AMBIANCES.find((x) => x.cle === cle);
    if (!a) return;
    const remplis = s.elements.some((e) => e.description.trim());
    const ecraser = remplis && (await confirmer({
      titre: `Remplacer aussi les choix déjà décrits par l'ambiance « ${a.nom} » ?`,
      message: "Sinon, seuls les éléments vides sont remplis.",
      action: "Tout remplacer",
      annuler: "Remplir les vides seulement",
      destructif: false,
    }));
    maj({ style: s.style || a.nom.toLowerCase(), elements: appliquerAmbiance(piece, s.elements, cle, ecraser) });
  };

  const enregistrer = (ensuite?: () => void) =>
    demarrerEnregistrement(async () => {
      const r = await enregistrerPlanche(id, { nom: s.nom, style: s.style, gamme: s.gamme, notes: s.notes, ficheId: s.ficheId || null, elements: s.elements });
      if (!r.ok) { toast.error(r.error); return; }
      setS((x) => ({ ...x, elements: normaliserElements(piece, r.elements) }));
      setModifie(false);
      toast.success("Planche enregistrée");
      router.refresh();
      ensuite?.();
    });

  const proposer = () =>
    demarrerProposition(async () => {
      if (modifie) {
        const r = await enregistrerPlanche(id, { nom: s.nom, style: s.style, gamme: s.gamme, notes: s.notes, ficheId: s.ficheId || null, elements: s.elements });
        if (!r.ok) { toast.error(r.error); return; }
      }
      const r = await proposerPlanche(id, consigne);
      if (!r.ok) { toast.error(r.error); return; }
      maj({ elements: r.elements });
      toast.success("Proposition de Claude ajoutée : relisez, changez au besoin, puis enregistrez.");
    });

  return (
    <div className="space-y-4 pb-20">
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Style et gamme</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="pl-nom">Nom</Label>
              <Input id="pl-nom" value={s.nom} maxLength={80} onChange={(e) => maj({ nom: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="pl-style">Style</Label>
              <Input id="pl-style" list="pl-styles" value={s.style} maxLength={80} placeholder="moderne, scandinave…" onChange={(e) => maj({ style: e.target.value })} />
              <datalist id="pl-styles">{AMBIANCES.map((a) => <option key={a.cle} value={a.nom.toLowerCase()} />)}</datalist>
            </div>
            <div className="space-y-1">
              <Label htmlFor="pl-gamme">Gamme visée</Label>
              <select id="pl-gamme" value={s.gamme} onChange={(e) => maj({ gamme: e.target.value as GammePlanche })} className="h-10 w-full rounded-md border bg-background px-2 text-sm">
                {GAMMES_PLANCHE.map((g) => <option key={g} value={g}>{NOM_GAMME_PLANCHE[g]}</option>)}
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <Label>Ambiances prêtes (remplit les choix, modifiables ensuite)</Label>
            <div className="flex flex-wrap gap-2">
              {AMBIANCES.map((a) => <Button key={a.cle} type="button" size="sm" variant="outline" onClick={() => ambiance(a.cle)}>{a.nom}</Button>)}
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1 space-y-1">
              <Label htmlFor="pl-consigne">Demander à Claude (facultatif)</Label>
              <Input id="pl-consigne" value={consigne} maxLength={500} placeholder="Ex. : le client aime le bois, budget serré, garder le plancher existant" onChange={(e) => setConsigne(e.target.value)} />
            </div>
            <Button type="button" variant="outline" disabled={proposition} onClick={proposer}><Sparkles className="h-4 w-4" /> {proposition ? "Claude réfléchit…" : "Proposer avec Claude"}</Button>
          </div>
          {fiches.length > 0 && (
            <div className="space-y-1 sm:max-w-sm">
              <Label htmlFor="pl-fiche">Fiche de mesures de la pièce</Label>
              <select id="pl-fiche" value={s.ficheId} onChange={(e) => maj({ ficheId: e.target.value })} className="h-10 w-full rounded-md border bg-background px-2 text-sm">
                <option value="">Aucune</option>
                {fiches.map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}
              </select>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Choix par élément</CardTitle></CardHeader>
        <CardContent className="divide-y">
          {defs.map((d) => {
            const e = elementDe(d.cle);
            const choix = d.categorie ? materiaux.filter((m) => m.categorie === d.categorie) : [];
            return (
              <div key={d.cle} className="grid gap-2 py-3 sm:grid-cols-[180px_1fr_240px] sm:items-center">
                <Label htmlFor={`pl-${d.cle}`} className="font-medium">{d.libelle}</Label>
                <Input id={`pl-${d.cle}`} value={e.description} maxLength={300} placeholder={`Ex. : ${d.exemple}`} onChange={(ev) => majElement(d.cle, { description: ev.target.value })} />
                {choix.length > 0 ? (
                  <select aria-label={`Matériau du catalogue : ${d.libelle}`} value={e.materialCode ?? ""} onChange={(ev) => majElement(d.cle, { materialCode: ev.target.value || null })}
                    className="h-10 w-full rounded-md border bg-background px-2 text-sm">
                    <option value="">Matériau du catalogue (facultatif)</option>
                    {choix.map((m) => <option key={m.code} value={m.code}>{m.nom}</option>)}
                  </select>
                ) : <span className="hidden text-xs text-muted-foreground sm:block">Décrit en mots (chiffré à la soumission)</span>}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Notes</CardTitle></CardHeader>
        <CardContent>
          <Textarea rows={3} value={s.notes} maxLength={2000} placeholder="Ce que le client aime, ce qu'il veut garder, contraintes…" onChange={(e) => maj({ notes: e.target.value })} />
        </CardContent>
      </Card>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-end gap-2">
          {modifie && <span className="mr-auto text-sm text-muted-foreground">Modifications non enregistrées</span>}
          <Button type="button" disabled={enregistrement} onClick={() => enregistrer()}><Save className="h-4 w-4" /> Enregistrer</Button>
          {lienRendu && (
            modifie ? (
              <Button type="button" variant="outline" disabled={enregistrement} onClick={() => enregistrer(() => router.push(lienRendu))}><Wand2 className="h-4 w-4" /> Enregistrer et faire le rendu IA</Button>
            ) : (
              <Link href={lienRendu}><Button type="button" variant="outline"><Wand2 className="h-4 w-4" /> Faire le rendu IA</Button></Link>
            )
          )}
        </div>
      </div>
    </div>
  );
}
