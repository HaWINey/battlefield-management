import Link from "next/link";
import { ClipboardPlus, Phone, Truck } from "lucide-react";
import { requireUser } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { lireReglagesFlotte, type Etape } from "@/lib/flotte/reglages";
import { GarderHorsLigne } from "./hors-ligne";

export const dynamic = "force-dynamic";
export const metadata = { title: "En cas d'urgence" };

/** Lien tel: d'un numéro nord-américain (10 chiffres → +1…), ou du numéro court tel quel (911, 811). */
function lienTel(t: string): string {
  const c = t.replace(/\D/g, "");
  if (c.length === 10) return `tel:+1${c}`;
  if (c.length === 11 && c.startsWith("1")) return `tel:+${c}`;
  return `tel:${c}`;
}

const NUMEROS = [
  { nom: "Urgence (police, ambulance, pompiers)", numero: "911", fort: true },
  { nom: "Info-Santé", numero: "811" },
  { nom: "CNESST", numero: "1 844 838-0808" },
];

function Marche({ titre, etapes }: { titre: string; etapes: Etape[] }) {
  if (!etapes.length) return null;
  return (
    <section className="rounded-lg border bg-card p-4">
      <h2 className="mb-3 text-lg font-semibold">{titre}</h2>
      <ol className="space-y-3">
        {etapes.map((e, i) => (
          <li key={i} className="flex gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{i + 1}</span>
            <div>
              <p className="font-medium">{e.titre}</p>
              {e.texte && <p className="text-sm text-muted-foreground">{e.texte}</p>}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * « En cas d'urgence » (module Camions et santé-sécurité, étape c, 2026-12-11) : numéros d'urgence, contacts d'urgence
 * de l'entreprise, marches à suivre (accident de la route, accident du travail) et boutons vers les rapports.
 * LISIBLE HORS CONNEXION : gardée par le service worker (public/sw-urgence.js, inscrit par <GarderHorsLigne />).
 */
export default async function Urgence() {
  await requireUser();
  const r = await lireReglagesFlotte(await getOrgId());
  const contacts = r.contactsUrgence.filter((c) => c.telephone?.trim());
  return (
    <div className="mx-auto w-full max-w-xl space-y-5 pb-24">
      <GarderHorsLigne />
      <h1 className="text-xl font-semibold">En cas d&apos;urgence</h1>

      <section className="space-y-2">
        {NUMEROS.map((n) => (
          <a
            key={n.numero}
            href={lienTel(n.numero)}
            className={`flex min-h-14 items-center gap-3 rounded-lg border px-4 ${n.fort ? "border-destructive bg-destructive text-destructive-foreground" : "bg-card"}`}
          >
            <Phone className="h-5 w-5 shrink-0" />
            <span className="flex-1">
              <span className="block text-lg font-semibold">{n.numero}</span>
              <span className={`block text-sm ${n.fort ? "" : "text-muted-foreground"}`}>{n.nom}</span>
            </span>
          </a>
        ))}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Contacts d&apos;urgence de l&apos;entreprise</h2>
        {contacts.length === 0 ? (
          <p className="rounded-lg border bg-card p-4 text-sm text-muted-foreground">Aucun contact d&apos;urgence n&apos;est encore inscrit. Demande au bureau de les ajouter.</p>
        ) : (
          contacts.map((c, i) => (
            <a key={i} href={lienTel(c.telephone)} className="flex min-h-14 items-center gap-3 rounded-lg border bg-card px-4">
              <Phone className="h-5 w-5 shrink-0 text-primary" />
              <span className="flex-1">
                <span className="block text-base font-semibold">{c.nom || "Contact d'urgence"}</span>
                <span className="block text-sm text-muted-foreground">{c.telephone}</span>
              </span>
            </a>
          ))
        )}
      </section>

      <div className="grid gap-2">
        <Link href="/m/sst/accident/nouveau" className="flex min-h-14 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-base font-medium text-primary-foreground">
          <Truck className="h-5 w-5" /> Rapport d&apos;accident de véhicule
        </Link>
        <Link href="/m/sst/nouveau" className="flex min-h-14 items-center justify-center gap-2 rounded-lg border bg-card px-4 text-base font-medium">
          <ClipboardPlus className="h-5 w-5" /> Registre : blessure, incident, premiers soins
        </Link>
      </div>

      <Marche titre="Accident de la route" etapes={r.marcheRoute} />
      <Marche titre="Accident du travail" etapes={r.marcheTravail} />
    </div>
  );
}
