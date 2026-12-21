"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, CloudOff, Download, Loader2, Minus, Plus, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { MiniMarkdown } from "@/components/mini-markdown";
import { ecrireCsv, lireCsv, type Grille } from "@/lib/fichiers/csv";
import { sauverDocument } from "../../edition-actions";

/**
 * Éditeur de document (texte Markdown ou tableau) avec sauvegarde AUTOMATIQUE 1 s après la
 * dernière frappe, à la fermeture de l'onglet et en quittant la page. Leçons des fiches : la valeur
 * de départ est figée dans un useRef (on ne compare jamais l'état à une prop), et l'action serveur
 * ne revalide pas la page (pas de boucle).
 */
type Etat = "enregistre" | "en_attente" | "enregistrement" | "echec" | "conflit";

export function Editeur({ id, nom, genre, contenu, version, retour }: {
  id: string; nom: string; genre: "texte" | "tableau"; contenu: string; version: string; retour: string;
}) {
  const [texte, setTexte] = useState(contenu);
  const [grille, setGrille] = useState<Grille>(() => (genre === "tableau" ? lireCsv(contenu) : [[""]]));
  const [etat, setEtat] = useState<Etat>("enregistre");
  const [erreur, setErreur] = useState("");
  const [onglet, setOnglet] = useState<"ecrire" | "apercu">("ecrire");
  const versionRef = useRef(version);
  const enregistreRef = useRef(genre === "tableau" ? ecrireCsv(lireCsv(contenu)) : contenu); // dernier contenu ENREGISTRÉ
  const courantRef = useRef(enregistreRef.current);
  const enCoursRef = useRef(false);
  const minuterie = useRef<ReturnType<typeof setTimeout> | null>(null);

  const courant = genre === "tableau" ? ecrireCsv(grille) : texte;
  courantRef.current = courant;

  const enregistrer = useCallback(async () => {
    if (enCoursRef.current) return;
    const aEnvoyer = courantRef.current;
    if (aEnvoyer === enregistreRef.current) { setEtat((e) => (e === "conflit" ? e : "enregistre")); return; }
    enCoursRef.current = true;
    setEtat("enregistrement");
    try {
      const r = await sauverDocument(id, aEnvoyer, versionRef.current);
      if (r.ok && r.version) {
        versionRef.current = r.version;
        enregistreRef.current = aEnvoyer;
        setErreur("");
        setEtat(courantRef.current === aEnvoyer ? "enregistre" : "en_attente");
      } else {
        setErreur(r.error ?? "Erreur");
        setEtat(r.conflit ? "conflit" : "echec");
      }
    } catch {
      setErreur("Connexion perdue — nouvel essai dans quelques secondes.");
      setEtat("echec");
    } finally {
      enCoursRef.current = false;
    }
  }, [id]);

  // Modification → enregistrement 1 s après la dernière frappe ; échec → nouvel essai à 5 s.
  useEffect(() => {
    if (etat === "conflit") return;
    if (courant === enregistreRef.current) return;
    setEtat((e) => (e === "enregistrement" || e === "echec" ? e : "en_attente"));
    if (minuterie.current) clearTimeout(minuterie.current);
    minuterie.current = setTimeout(() => void enregistrer(), etat === "echec" ? 5000 : 1000);
    return () => { if (minuterie.current) clearTimeout(minuterie.current); };
  }, [courant, etat, enregistrer]);

  useEffect(() => {
    const cache = () => { if (document.visibilityState === "hidden") void enregistrer(); };
    const quitter = (e: BeforeUnloadEvent) => { if (courantRef.current !== enregistreRef.current) { void enregistrer(); e.preventDefault(); e.returnValue = ""; } };
    document.addEventListener("visibilitychange", cache);
    window.addEventListener("beforeunload", quitter);
    return () => { document.removeEventListener("visibilitychange", cache); window.removeEventListener("beforeunload", quitter); };
  }, [enregistrer]);

  const modifierCellule = (l: number, c: number, v: string) => setGrille((g) => g.map((ligne, i) => (i === l ? ligne.map((x, j) => (j === c ? v : x)) : ligne)));
  const ajouterLigne = () => setGrille((g) => [...g, Array(g[0].length).fill("")]);
  const ajouterColonne = () => setGrille((g) => g.map((l) => [...l, ""]));
  const retirerLigne = (i: number) => setGrille((g) => (g.length > 1 ? g.filter((_, k) => k !== i) : g));
  const retirerColonne = (j: number) => setGrille((g) => (g[0].length > 1 ? g.map((l) => l.filter((_, k) => k !== j)) : g));
  const lettre = (j: number) => (j < 26 ? String.fromCharCode(65 + j) : `${String.fromCharCode(64 + Math.floor(j / 26))}${String.fromCharCode(65 + (j % 26))}`);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border bg-card" data-editeur={genre}>
      <header className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <Link href={retour} onClick={() => void enregistrer()}><Button variant="ghost" size="sm"><ArrowLeft className="h-4 w-4" /> Fichiers</Button></Link>
        <h1 className="min-w-0 flex-1 truncate text-sm font-semibold" title={nom}>{nom}</h1>
        <span data-sauvegarde={etat} className={cn("flex items-center gap-1.5 text-xs", etat === "echec" || etat === "conflit" ? "text-destructive" : "text-muted-foreground")}>
          {etat === "enregistre" && <><Check className="h-3.5 w-3.5 text-success" /> Enregistré</>}
          {etat === "en_attente" && <>Modifications non enregistrées…</>}
          {etat === "enregistrement" && <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Enregistrement…</>}
          {etat === "echec" && <><CloudOff className="h-3.5 w-3.5" /> Échec — nouvel essai</>}
          {etat === "conflit" && <><TriangleAlert className="h-3.5 w-3.5" /> Modifié ailleurs</>}
        </span>
        <a href={`/api/files/${id}?download=1`} onClick={() => void enregistrer()}><Button variant="outline" size="sm"><Download className="h-4 w-4" /> Télécharger</Button></a>
      </header>
      {erreur && <p className="border-b bg-destructive/5 px-3 py-2 text-xs text-destructive" role="alert">{erreur}</p>}

      {genre === "texte" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex gap-1 border-b px-3 py-1.5 text-sm" role="tablist">
            {(["ecrire", "apercu"] as const).map((o) => (
              <button key={o} type="button" role="tab" aria-selected={onglet === o} onClick={() => setOnglet(o)}
                className={cn("rounded-md px-3 py-1", onglet === o ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground")}>
                {o === "ecrire" ? "Écrire" : "Aperçu"}
              </button>
            ))}
            <span className="ml-auto hidden self-center text-xs text-muted-foreground sm:inline"># Titre · **gras** · - liste · | tableau |</span>
          </div>
          {onglet === "ecrire" ? (
            <textarea value={texte} onChange={(e) => setTexte(e.target.value)} aria-label="Contenu du document" autoFocus spellCheck
              className="min-h-0 w-full flex-1 resize-none bg-background p-4 text-sm leading-relaxed outline-none md:px-10" placeholder="Écrivez ici…" />
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto p-4 text-sm md:px-10"><MiniMarkdown texte={texte || "_Document vide._"} /></div>
          )}
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="border-collapse text-sm" data-tableau>
            <thead>
              <tr>
                <th className="sticky left-0 top-0 z-20 w-10 border bg-muted" />
                {grille[0].map((_, j) => (
                  <th key={j} className="group sticky top-0 z-10 min-w-[8rem] border bg-muted px-1 py-0.5 text-xs font-medium text-muted-foreground">
                    <span className="flex items-center justify-center gap-1">{lettre(j)}
                      <button type="button" aria-label={`Retirer la colonne ${lettre(j)}`} onClick={() => retirerColonne(j)} className="opacity-0 hover:text-destructive group-hover:opacity-100 [@media(hover:none)]:opacity-100"><Minus className="h-3 w-3" /></button>
                    </span>
                  </th>
                ))}
                <th className="sticky top-0 z-10 border bg-muted px-1"><button type="button" aria-label="Ajouter une colonne" onClick={ajouterColonne} className="p-1 hover:text-primary"><Plus className="h-3.5 w-3.5" /></button></th>
              </tr>
            </thead>
            <tbody>
              {grille.map((ligne, i) => (
                <tr key={i} className="group">
                  <td className="sticky left-0 z-10 border bg-muted px-1 text-center text-xs text-muted-foreground">
                    <span className="flex items-center justify-center gap-0.5">{i + 1}
                      <button type="button" aria-label={`Retirer la ligne ${i + 1}`} onClick={() => retirerLigne(i)} className="opacity-0 hover:text-destructive group-hover:opacity-100 [@media(hover:none)]:opacity-100"><Minus className="h-3 w-3" /></button>
                    </span>
                  </td>
                  {ligne.map((v, j) => (
                    <td key={j} className="border p-0">
                      <input value={v} aria-label={`Cellule ${lettre(j)}${i + 1}`} data-cellule={`${i}:${j}`}
                        onChange={(e) => modifierCellule(i, j, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key !== "Enter") return;
                          e.preventDefault();
                          if (i === grille.length - 1) ajouterLigne();
                          setTimeout(() => (document.querySelector(`[data-cellule="${i + 1}:${j}"]`) as HTMLInputElement | null)?.focus(), 0);
                        }}
                        className={cn("w-full min-w-[8rem] bg-transparent px-2 py-1 outline-none focus:bg-primary/5 focus:ring-2 focus:ring-inset focus:ring-primary", i === 0 && "font-semibold")} />
                    </td>
                  ))}
                  <td />
                </tr>
              ))}
            </tbody>
          </table>
          <div className="p-2"><Button variant="outline" size="sm" onClick={ajouterLigne}><Plus className="h-4 w-4" /> Ajouter une ligne</Button></div>
          <p className="px-3 pb-3 text-xs text-muted-foreground">Enregistré en CSV : s&apos;ouvre aussi dans Excel. La 1re ligne sert de titres. Entrée = cellule du dessous.</p>
        </div>
      )}
    </div>
  );
}

