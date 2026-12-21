import Link from "next/link";

/** Rappel de l'assistant de démarrage (module 13 R14) : propriétaire d'une nouvelle entreprise, jamais Exemple. */
export function BandeauDemarrage({ faites, total }: { faites: number; total: number }) {
  return (
    <div role="status" data-bandeau-demarrage="" className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted px-4 py-2 text-sm">
      <span>Terminez la configuration de votre entreprise ({faites}/{total} étapes).</span>
      <Link href="/demarrage" className="font-medium text-primary underline">Reprendre l&apos;assistant</Link>
    </div>
  );
}
