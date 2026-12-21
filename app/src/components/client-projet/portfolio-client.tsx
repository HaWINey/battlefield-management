"use client";

/**
 * Case « portfolio » (J3) de la page de suivi : le client permet que l'entreprise montre les photos et la 3D de son
 * projet (sans son nom ni son adresse), ou retire sa permission. Rien n'est publié tout seul : l'équipe prépare un lot
 * et décide. Route publique du projet (jeton dans l'adresse).
 */

import { useState } from "react";

export function PortfolioClient({ url, permisAuDepart, entreprise }: { url: string; permisAuDepart: boolean; entreprise: string }) {
  const [permis, setPermis] = useState(permisAuDepart);
  const [etat, setEtat] = useState<"pret" | "envoi" | "ok" | "erreur">("pret");
  async function changer(v: boolean) {
    setPermis(v);
    setEtat("envoi");
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ permis: v }) });
      if (!r.ok) throw new Error();
      setEtat("ok");
    } catch {
      setPermis(!v);
      setEtat("erreur");
    }
  }
  return (
    <section className="rounded-lg border bg-card p-4 text-sm" data-portfolio-client>
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" className="mt-1 h-4 w-4 accent-[hsl(var(--primary))]" checked={permis} disabled={etat === "envoi"} onChange={(e) => changer(e.target.checked)} data-portfolio-case />
        <span>
          <span className="font-medium">J&apos;accepte que {entreprise} montre mon projet</span>
          <span className="mt-0.5 block text-muted-foreground">Photos avant / après et image 3D, sur son site et ses réseaux, sans mon nom ni mon adresse. Je peux décocher en tout temps.</span>
        </span>
      </label>
      {etat === "ok" && <p className="mt-2 text-xs text-muted-foreground" role="status">{permis ? "Merci ! C'est noté." : "C'est noté : nous ne montrerons pas votre projet."}</p>}
      {etat === "erreur" && <p className="mt-2 text-xs text-destructive" role="alert">Changement impossible pour le moment : réessayez.</p>}
    </section>
  );
}
