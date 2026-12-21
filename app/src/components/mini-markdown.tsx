import * as React from "react";

/**
 * Rendu Markdown MINIMAL et SÛR pour les réponses de l'assistant : titres, paragraphes, listes,
 * blocs de code, tableaux simples, **gras**, *italique*, `code`. Produit des éléments React —
 * jamais de HTML injecté (aucun dangerouslySetInnerHTML) : un texte ne peut pas exécuter de code.
 */

function enLigne(texte: string, cle: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g;
  let dernier = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(texte))) {
    if (m.index > dernier) out.push(texte.slice(dernier, m.index));
    const t = m[0];
    const k = `${cle}-${i++}`;
    if (t.startsWith("`")) out.push(<code key={k} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">{t.slice(1, -1)}</code>);
    else if (t.startsWith("**")) out.push(<strong key={k}>{t.slice(2, -2)}</strong>);
    else out.push(<em key={k}>{t.slice(1, -1)}</em>);
    dernier = m.index + t.length;
  }
  if (dernier < texte.length) out.push(texte.slice(dernier));
  return out;
}

const cellules = (ligne: string) => ligne.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());

export function MiniMarkdown({ texte }: { texte: string }) {
  const lignes = texte.replace(/\r\n?/g, "\n").split("\n");
  const blocs: React.ReactNode[] = [];
  let i = 0;
  let n = 0;
  while (i < lignes.length) {
    const l = lignes[i];
    const k = `b${n++}`;
    if (l.trim().startsWith("```")) {
      const code: string[] = [];
      i++;
      while (i < lignes.length && !lignes[i].trim().startsWith("```")) code.push(lignes[i++]);
      i++;
      blocs.push(<pre key={k} className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed">{code.join("\n")}</pre>);
      continue;
    }
    const titre = /^(#{1,4})\s+(.*)$/.exec(l);
    if (titre) {
      const taille = titre[1].length <= 2 ? "text-base" : "text-sm";
      blocs.push(<p key={k} className={`${taille} font-semibold`}>{enLigne(titre[2], k)}</p>);
      i++;
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < lignes.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lignes[i + 1])) {
      const tete = cellules(l);
      i += 2;
      const rangees: string[][] = [];
      while (i < lignes.length && /^\s*\|.*\|\s*$/.test(lignes[i])) rangees.push(cellules(lignes[i++]));
      blocs.push(
        <div key={k} className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead><tr>{tete.map((c, j) => <th key={j} className="border-b px-2 py-1 text-left font-semibold">{enLigne(c, `${k}h${j}`)}</th>)}</tr></thead>
            <tbody>{rangees.map((r, ri) => <tr key={ri}>{r.map((c, j) => <td key={j} className="border-b px-2 py-1 align-top">{enLigne(c, `${k}r${ri}c${j}`)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) {
      const numerotee = /^\s*\d+[.)]/.test(l);
      const items: string[] = [];
      while (i < lignes.length && /^\s*([-*•]|\d+[.)])\s+/.test(lignes[i])) items.push(lignes[i++].replace(/^\s*([-*•]|\d+[.)])\s+/, ""));
      const Liste = numerotee ? "ol" : "ul";
      blocs.push(
        <Liste key={k} className={`${numerotee ? "list-decimal" : "list-disc"} space-y-0.5 pl-5`}>
          {items.map((it, j) => <li key={j}>{enLigne(it, `${k}-${j}`)}</li>)}
        </Liste>,
      );
      continue;
    }
    if (!l.trim()) { i++; continue; }
    // La 1re ligne est toujours prise (sinon une ligne non reconnue, ex. « | texte », bloquerait la lecture).
    const para: string[] = [lignes[i++]];
    while (i < lignes.length && lignes[i].trim() && !/^(#{1,4}\s|```|\s*([-*•]|\d+[.)])\s+|\s*\|)/.test(lignes[i])) para.push(lignes[i++]);
    blocs.push(<p key={k} className="whitespace-pre-wrap">{enLigne(para.join("\n"), k)}</p>);
  }
  return <div className="space-y-2 text-sm leading-relaxed">{blocs}</div>;
}
