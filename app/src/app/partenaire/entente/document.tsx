/**
 * Document d'entente affiché dans un iframe isolé (srcDoc = HTML généré par
 * lib/partenaires/entente.ts, qui échappe déjà les champs saisis).
 * sandbox sans allow-scripts : aucun script ne s'exécute dans le document ;
 * allow-same-origin + allow-modals : nécessaires pour lancer l'impression depuis la page.
 */
export function DocumentEntente({ id, html, titre }: { id: string; html: string; titre: string }) {
  return (
    <iframe
      id={id}
      title={titre}
      srcDoc={html}
      sandbox="allow-same-origin allow-modals"
      className="h-[80vh] w-full rounded-xl border bg-white shadow-sm"
    />
  );
}
