import type { Metadata } from "next";
import Link from "next/link";
import { courrielContact } from "@/lib/config/url-app";

export const metadata: Metadata = { title: "Conditions d'utilisation" };
export const dynamic = "force-dynamic";

export default function Conditions() {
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
        <h1 className="mt-6 text-4xl font-extrabold uppercase text-[#F2EFE8]">Conditions d&apos;utilisation</h1>
        <div className="mt-8 space-y-5 text-[15px] leading-relaxed">
          <p>
            Battlefield Management est en phase d&apos;accès anticipé. L&apos;inscription à la liste
            d&apos;attente ne constitue pas un contrat de service : elle te réserve une place et le
            tarif fondateur annoncé au lancement.
          </p>
          <p>
            Les conditions complètes du service seront publiées à l&apos;ouverture des comptes.
            Questions :{" "}
            {contact ? (
              <a href={`mailto:${contact}`} className="text-[#F26419] underline-offset-4 hover:underline">
                {contact}
              </a>
            ) : (
              "l'administrateur de cette instance"
            )}
            .
          </p>
        </div>
      </div>
    </main>
  );
}
