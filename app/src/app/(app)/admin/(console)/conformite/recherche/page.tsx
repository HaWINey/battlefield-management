import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { exigerConsole } from "@/lib/console/garde";
import { COOKIE_CONFORMITE, ConformiteRefusee, rechercheTransversale, sessionConformite } from "@/lib/console/conformite";
import { PageHeader } from "@/components/page-header";
import { formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** Recherche transversale (R5) : mot-clé dans les documents et messages de toutes les entreprises (journalisée). */
export default async function RechercheConformite({ searchParams }: { searchParams: { q?: string } }) {
  const admin = await exigerConsole();
  const sessionId = cookies().get(COOKIE_CONFORMITE)?.value;
  if (!(await sessionConformite(admin.id, sessionId))) redirect("/admin/conformite");
  const q = (searchParams.q ?? "").trim();
  let resultats: Awaited<ReturnType<typeof rechercheTransversale>> = [];
  let erreur: string | null = null;
  try {
    resultats = await rechercheTransversale(admin, sessionId, q);
  } catch (e) {
    if (!(e instanceof ConformiteRefusee)) throw e;
    erreur = e.message;
  }
  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Mode Conformité — lecture seule" title={`Recherche : « ${q} »`} description={erreur ?? `${resultats.length} résultat(s), toutes les entreprises`} />
      <ul className="divide-y rounded-md border text-sm">
        {resultats.map((r) => (
          <li key={`${r.type}-${r.id}`} className="space-y-1 px-4 py-2">
            <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
              <Link className="hover:underline" href={`/admin/conformite/${r.organizationId}?ressource=${r.type === "document" ? "documents" : "messages"}&q=${encodeURIComponent(q)}`}>{r.organisation}</Link>
              <span>{r.type} · {formatDateTime(r.date)}</span>
            </div>
            <p className="whitespace-pre-line">{r.texte}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
