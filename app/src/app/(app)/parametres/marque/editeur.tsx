"use client";

import { useMemo, useState, useTransition, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { diagnostiquerContraste, normaliserHex } from "@/lib/marque/couleurs";
import { marqueDepuis } from "@/lib/marque/marque";
import { variablesTheme } from "@/lib/marque/theme";
import { GOOGLE_FONTS_PERMISES, lirePolice } from "@/lib/marque/polices";
import type { Proposition } from "@/lib/marque/extraction";
import { useValeursSection } from "@/components/reglages/magasin";
import { analyserGuideMarque, deposerFichierMarque, enregistrerMarque, retirerFichierMarque } from "./actions";

type Valeurs = {
  couleurPrimaire: string; couleurSecondaire: string; couleurAccent: string; couleurTexteSurPrimaire: string;
  policeTitres: string; policeTexte: string; rayonBordure: string; tonCommunication: string; signatureCourriel: string;
};
type Sorte = "logo" | "logo-sombre" | "icone";

const LIBELLES_FICHIERS: Record<Sorte, string> = { logo: "Logo", "logo-sombre": "Logo pour fond sombre", icone: "Icône (application, onglet)" };

function Couleur({ nom, libelle, valeur, onChange, requis }: { nom: string; libelle: string; valeur: string; onChange: (v: string) => void; requis?: boolean }) {
  const hex = normaliserHex(valeur);
  return (
    <div className="space-y-1">
      <Label htmlFor={nom}>{libelle}</Label>
      <div className="flex items-center gap-2">
        <input type="color" aria-label={`${libelle} (sélecteur)`} value={hex ?? "#000000"} onChange={(e) => onChange(e.target.value)} className="h-9 w-10 cursor-pointer rounded border bg-transparent" />
        <Input id={nom} name={nom} value={valeur} required={requis} placeholder={requis ? "#RRGGBB" : "facultatif"} onChange={(e) => onChange(e.target.value)} className="font-mono" />
      </div>
    </div>
  );
}

function Police({ nom, libelle, valeur, onChange }: { nom: string; libelle: string; valeur: string; onChange: (v: string) => void }) {
  const fichier = lirePolice(valeur)?.type === "fichier";
  return (
    <div className="space-y-1">
      <Label htmlFor={nom}>{libelle}</Label>
      <select id={nom} name={nom} value={valeur} onChange={(e) => onChange(e.target.value)} className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm">
        <option value="">Police système</option>
        {fichier && <option value={valeur}>Fichier .woff2 téléversé</option>}
        {GOOGLE_FONTS_PERMISES.map((p) => <option key={p} value={p}>{p}</option>)}
      </select>
    </div>
  );
}

export function EditeurMarque(p: {
  operatrice: boolean;
  nom: string;
  valeurs: Valeurs;
  fichiers: Record<Sorte, string | null>;
  logosIntegres: boolean;
  valideLe: string | null;
  extraction: { proposition: Proposition; erreurIa: string | null; le: string | null } | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  // Dans les Réglages : valeurs tenues par le magasin « Enregistrer tout » (gardées d'un onglet à l'autre) ; l'aperçu
  // suit la saisie. Les téléversements (logos, polices) et l'analyse du guide restent immédiats.
  const s = useValeursSection("marque", p.valeurs);
  const v = s.valeurs;
  const [prop, setProp] = useState(p.extraction);
  const maj = (k: keyof Valeurs) => (x: string) => s.maj({ [k]: x } as Partial<Valeurs>);

  const apercu = useMemo(() => {
    const primaire = normaliserHex(v.couleurPrimaire);
    if (!primaire) return null;
    const m = marqueDepuis(
      {
        couleurPrimaire: primaire, couleurSecondaire: v.couleurSecondaire || null, couleurAccent: v.couleurAccent || null,
        couleurTexteSurPrimaire: v.couleurTexteSurPrimaire === "auto" ? "" : v.couleurTexteSurPrimaire,
        policeTitres: null, policeTexte: null, rayonBordure: v.rayonBordure || null, tonCommunication: null, signatureCourriel: null,
        logoDocumentId: null, logoSombreDocumentId: null, iconeDocumentId: null, nuances: null,
      },
      { operatrice: false },
    );
    const t = variablesTheme(m);
    return { m, diag: diagnostiquerContraste(primaire), clair: t.clair as CSSProperties, sombre: t.sombre as CSSProperties };
  }, [v]);

  const avertissements = apercu ? [...apercu.diag.avertissements] : [];
  if (apercu && v.couleurTexteSurPrimaire !== "auto" && normaliserHex(v.couleurTexteSurPrimaire) !== apercu.diag.texteSurPrimaire) {
    avertissements.push(`Texte des boutons imposé : le calcul de contraste proposerait ${apercu.diag.texteSurPrimaire === "#ffffff" ? "le blanc" : "le noir"}.`);
  }

  const analyser = (fd: FormData) =>
    start(async () => {
      const r = await analyserGuideMarque(fd);
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      if ("proposition" in r && r.proposition) setProp({ proposition: r.proposition, erreurIa: r.erreurIa ?? null, le: new Date().toISOString() });
      if ("erreurIa" in r && r.erreurIa) toast.warning(r.erreurIa); else toast.success("Proposition prête : vérifiez chaque valeur.");
    });

  const deposer = (sorte: string, fichier: File) =>
    start(async () => {
      const fd = new FormData();
      fd.set("sorte", sorte);
      fd.set("fichier", fichier);
      const r = await deposerFichierMarque(fd);
      if (r.ok) { toast.success("Fichier enregistré"); router.refresh(); } else toast.error(r.error ?? "Erreur");
    });

  const retirer = (sorte: string) =>
    start(async () => {
      const r = await retirerFichierMarque(sorte);
      if (r.ok) { toast.success("Fichier retiré"); router.refresh(); } else toast.error(r.error ?? "Erreur");
    });

  const reprendre = (k: keyof Valeurs, x: string | null | undefined) => x && s.maj({ [k]: x } as Partial<Valeurs>);
  const pr = prop?.proposition;

  return (
    <div className="space-y-8">
      {p.operatrice && (
        <p className="rounded-md border bg-muted/40 p-3 text-sm text-muted-foreground">
          Organisation opératrice : le thème de l&apos;application garde son habillage d&apos;origine. Les PDF, courriels et pages publiques
          suivent les valeurs ci-dessous{p.logosIntegres ? " (logos d'origine tant qu'aucun logo n'est déposé)" : ""}.
        </p>
      )}

      <section className="space-y-3">
        <h2 className="text-base font-medium">1. Partir de votre guide de marque</h2>
        <p className="text-sm text-muted-foreground">Déposez votre guide (PDF), votre logo (PNG, JPEG, SVG) ou l&apos;adresse de votre site. L&apos;IA propose des valeurs ; rien n&apos;est appliqué avant votre validation.</p>
        <form action={analyser} className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="guide">Fichiers (6 au plus, 15 Mo chacun)</Label>
            <Input id="guide" name="guide" type="file" multiple accept="application/pdf,image/png,image/jpeg,image/webp,image/svg+xml" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="url">Adresse du site</Label>
            <Input id="url" name="url" type="url" placeholder="https://monentreprise.ca" />
          </div>
          <div className="sm:col-span-2"><Button type="submit" disabled={pending}>{pending ? "Analyse…" : "Analyser"}</Button></div>
        </form>
        {pr && (
          <div className="space-y-2 rounded-md border p-4 text-sm" data-proposition>
            <p className="font-medium">Proposition{prop?.le ? ` du ${new Date(prop.le).toLocaleDateString("fr-CA")}` : ""}</p>
            {prop?.erreurIa && <p className="text-destructive">{prop.erreurIa}</p>}
            <ul className="space-y-1">
              {([
                ["couleurPrimaire", "Couleur primaire", pr.couleurPrimaire],
                ["couleurSecondaire", "Couleur secondaire", pr.couleurSecondaire],
                ["couleurAccent", "Couleur d'accent", pr.couleurAccent],
                ["policeTitres", "Police des titres", pr.policeTitres],
                ["policeTexte", "Police du texte", pr.policeTexte],
                ["tonCommunication", "Ton", pr.tonCommunication],
                ["signatureCourriel", "Signature", pr.signatureCourriel],
              ] as [keyof Valeurs, string, string | null][]).filter(([, , x]) => x).map(([k, libelle, x]) => (
                <li key={k} className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground">{libelle} :</span>
                  {k.startsWith("couleur") && <span className="inline-block h-4 w-4 rounded border" style={{ background: x ?? undefined }} />}
                  <span className={k.startsWith("couleur") ? "font-mono" : ""}>{x}</span>
                  <Button type="button" size="sm" variant="outline" onClick={() => reprendre(k, x)}>Utiliser</Button>
                </li>
              ))}
            </ul>
            {pr.couleursLogo.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">Couleurs mesurées sur le logo :</span>
                {pr.couleursLogo.map((c) => (
                  <button key={c.hex} type="button" title={`${c.hex} (${Math.round(c.part * 100)} %) — utiliser comme primaire`} onClick={() => reprendre("couleurPrimaire", c.hex)} className="h-6 w-6 rounded border" style={{ background: c.hex }} />
                ))}
              </div>
            )}
            {pr.ecartLogo && <p className="text-destructive">La couleur primaire proposée n&apos;apparaît pas dans le logo : à vérifier.</p>}
            {pr.policesRefusees.length > 0 && <p className="text-muted-foreground">Polices hors de la liste permise : {pr.policesRefusees.join(", ")} (choisissez une police de la liste ou téléversez un .woff2).</p>}
            {pr.remarques && <p className="text-muted-foreground">Remarques : {pr.remarques}</p>}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-medium">2. Logos et icône</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {(Object.keys(LIBELLES_FICHIERS) as Sorte[]).map((s) => (
            <div key={s} className="space-y-2 rounded-md border p-3">
              <p className="text-sm font-medium">{LIBELLES_FICHIERS[s]}</p>
              <div className={`flex h-20 items-center justify-center rounded ${s === "logo-sombre" ? "bg-neutral-900" : "bg-muted/40"}`}>
                {p.fichiers[s] ? (
                  // eslint-disable-next-line @next/next/no-img-element -- fichier servi par /api/marque
                  <img src={p.fichiers[s]!} alt={LIBELLES_FICHIERS[s]} className="max-h-16 max-w-full object-contain" />
                ) : (
                  <span className="text-xs text-muted-foreground">{p.logosIntegres && s !== "icone" ? "Logo d'origine" : "Aucun"}</span>
                )}
              </div>
              <Input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" disabled={pending} aria-label={`Déposer : ${LIBELLES_FICHIERS[s]}`}
                onChange={(e) => { const f = e.target.files?.[0]; if (f) deposer(s, f); e.target.value = ""; }} />
              {p.fichiers[s] && <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => retirer(s)}>Retirer</Button>}
            </div>
          ))}
        </div>
      </section>

      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (s.enregistrer) { void s.enregistrer(); return; }
          const fd = new FormData(e.currentTarget);
          start(async () => {
            const r = await enregistrerMarque(fd);
            if (r.ok) { toast.success("Image de marque enregistrée"); router.refresh(); } else toast.error(r.error ?? "Erreur");
          });
        }}
      >
        {s.erreur && <p role="alert" className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">Non enregistré : {s.erreur}</p>}
        <section className="space-y-3">
          <h2 className="text-base font-medium">3. Valeurs</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Couleur nom="couleurPrimaire" libelle="Couleur primaire" valeur={v.couleurPrimaire} onChange={maj("couleurPrimaire")} requis />
            <Couleur nom="couleurSecondaire" libelle="Couleur secondaire" valeur={v.couleurSecondaire} onChange={maj("couleurSecondaire")} />
            <Couleur nom="couleurAccent" libelle="Couleur d'accent" valeur={v.couleurAccent} onChange={maj("couleurAccent")} />
            <div className="space-y-1">
              <Label htmlFor="couleurTexteSurPrimaire">Texte sur la couleur primaire</Label>
              <select id="couleurTexteSurPrimaire" name="couleurTexteSurPrimaire" value={v.couleurTexteSurPrimaire} onChange={(e) => maj("couleurTexteSurPrimaire")(e.target.value)} className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm">
                <option value="auto">Calculé (contraste)</option>
                <option value="#ffffff">Blanc</option>
                <option value="#000000">Noir</option>
              </select>
            </div>
            <Police nom="policeTitres" libelle="Police des titres" valeur={v.policeTitres} onChange={maj("policeTitres")} />
            <Police nom="policeTexte" libelle="Police du texte" valeur={v.policeTexte} onChange={maj("policeTexte")} />
            <div className="space-y-1">
              <Label htmlFor="rayonBordure">Arrondi des coins</Label>
              <Input id="rayonBordure" name="rayonBordure" value={v.rayonBordure} placeholder="ex. 0.5rem" onChange={(e) => maj("rayonBordure")(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="signatureCourriel">Signature des messages</Label>
              <Input id="signatureCourriel" name="signatureCourriel" value={v.signatureCourriel} maxLength={80} onChange={(e) => maj("signatureCourriel")(e.target.value)} />
            </div>
            <div className="space-y-1 sm:col-span-2 lg:col-span-3">
              <Label htmlFor="tonCommunication">Ton des textes rédigés par l&apos;IA</Label>
              <Textarea id="tonCommunication" name="tonCommunication" value={v.tonCommunication} maxLength={600} placeholder="ex. Chaleureux, vouvoiement, phrases courtes." onChange={(e) => maj("tonCommunication")(e.target.value)} />
            </div>
          </div>
          <div className="space-y-2 rounded-md border p-3 text-sm">
            <p className="font-medium">Polices téléversées (.woff2)</p>
            <div className="flex flex-wrap gap-3">
              {(["police-titres", "police-texte"] as const).map((s) => (
                <label key={s} className="flex items-center gap-2">
                  <span className="text-muted-foreground">{s === "police-titres" ? "Titres" : "Texte"}</span>
                  <Input type="file" accept=".woff2,font/woff2" disabled={pending} className="max-w-xs"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) deposer(s, f); e.target.value = ""; }} />
                </label>
              ))}
            </div>
          </div>
        </section>

        <section className="space-y-3" aria-label="Aperçu">
          <h2 className="text-base font-medium">4. Aperçu</h2>
          {avertissements.length > 0 && (
            <ul className="space-y-1 rounded-md border border-destructive/40 p-3 text-sm text-destructive" data-avertissements>
              {avertissements.map((a) => <li key={a}>{a}</li>)}
            </ul>
          )}
          {apercu ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {(["clair", "sombre"] as const).map((mode) => (
                <div key={mode} className={mode === "sombre" ? "dark" : ""}>
                  <div style={apercu[mode]} className="space-y-3 rounded-lg border bg-background p-4 text-foreground">
                    <p className="text-xs text-muted-foreground">{mode === "clair" ? "Mode clair" : "Mode sombre"}</p>
                    <p className="text-lg font-semibold">{p.nom}</p>
                    <div className="flex flex-wrap gap-2">
                      <span className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground" style={{ borderRadius: v.rayonBordure || undefined }}>Bouton principal</span>
                      <span className="inline-flex h-9 items-center rounded-md bg-accent px-4 text-sm font-medium text-accent-foreground">Accent</span>
                    </div>
                    <p className="text-sm">Texte courant avec <span className="text-primary underline">un lien</span>.</p>
                    <div className="rounded-md border bg-card p-3 text-sm text-muted-foreground">Carte : texte secondaire.</div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-destructive">Couleur primaire invalide.</p>
          )}
          {apercu && (
            <p className="text-xs text-muted-foreground">
              Contraste du texte des boutons : {apercu.diag.ratioTexteSurPrimaire.toFixed(2)}:1 · couleur primaire sur blanc : {apercu.diag.ratioPrimaireSurBlanc.toFixed(2)}:1 (minimum 4,5:1).
            </p>
          )}
        </section>

        <div className="flex flex-wrap items-center gap-3">
          {s.dansMagasin ? (
            <>
              <button type="submit" hidden aria-hidden tabIndex={-1} />
              {s.modifiee && <span className="text-sm text-muted-foreground">Valeurs modifiées : « Enregistrer tout » en bas les valide et les applique.</span>}
            </>
          ) : (
            <Button type="submit" disabled={pending || !apercu}>Valider et appliquer</Button>
          )}
          {p.valideLe && <span className="text-xs text-muted-foreground">Dernière validation : {new Date(p.valideLe).toLocaleString("fr-CA")}</span>}
        </div>
      </form>
    </div>
  );
}
