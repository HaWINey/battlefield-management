import type { Metadata } from "next";
import Link from "next/link";
import { courrielContact } from "@/lib/config/url-app";

export const metadata: Metadata = { title: "Confidentialité" };
export const dynamic = "force-dynamic";

export default function Confidentialite() {
  const contact = courrielContact();
  return (
    <main className="min-h-dvh bg-[#14161A] text-[#D8D2C4]">
      <div className="lp-hazard" aria-hidden />
      <div className="mx-auto max-w-3xl px-5 py-16 sm:px-8">
        <Link
          href="/"
          className="font-mono text-xs font-semibold uppercase tracking-[0.18em] text-[#F26419] transition-colors hover:text-[#F2EFE8]"
        >
          ← Retour
        </Link>
        <h1 className="mt-6 text-4xl font-extrabold uppercase text-[#F2EFE8]">Confidentialité</h1>
        <div className="mt-8 space-y-5 text-[15px] leading-relaxed">
          <p>
            On collecte une seule chose sur cette page : ton adresse courriel, si tu la donnes, pour
            te contacter à l&apos;ouverture de l&apos;accès anticipé. Elle n&apos;est jamais vendue
            ni partagée.
          </p>
          <p>
            Les données sont hébergées au Canada. Tu peux demander leur suppression en tout temps à{" "}
            {contact ? (
              <a href={`mailto:${contact}`} className="text-[#F26419] underline-offset-4 hover:underline">
                {contact}
              </a>
            ) : (
              "l'administrateur de cette instance"
            )}
            .
          </p>
          <p>Aucun témoin (cookie) publicitaire n&apos;est utilisé sur ce site.</p>
        </div>
      </div>
    </main>
  );
}
