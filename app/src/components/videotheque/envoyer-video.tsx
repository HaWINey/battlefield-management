"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LIBELLE_MOMENT, LIBELLE_TYPE, type MomentVideo, type TypeProjetVideo } from "@/lib/videotheque/modele";
import { apercuEnvoiVideoDossier, envoyerVideoDossier } from "@/app/(app)/agenda/videotheque-actions";
import { confirmer } from "@/components/ui/confirmation";

/**
 * « Envoyer maintenant » : choix de la vidéo (cases actives de la vidéothèque), APERÇU (destinataire, canal, texte exact,
 * raisons de refus) dans la confirmation, puis envoi. Déjà envoyée : seconde confirmation pour la renvoyer.
 */
export function EnvoyerVideo({ projectId, leadId, choix, typeRetenu }: { projectId: string | null; leadId: string | null; choix: { moment: MomentVideo; type: TypeProjetVideo; titre: string }[]; typeRetenu: TypeProjetVideo }) {
  const router = useRouter();
  const defaut = choix.find((c) => c.type === typeRetenu) ?? choix[0];
  const [cle, setCle] = useState(defaut ? `${defaut.moment}:${defaut.type}` : "");
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);

  if (!choix.length) return <p className="text-xs text-muted-foreground">Aucune vidéo active dans la vidéothèque (Réglages → Disponibilités).</p>;

  const envoyer = () => {
    const c = choix.find((x) => `${x.moment}:${x.type}` === cle);
    if (!c) return;
    start(async () => {
      setMessage(null);
      const a = await apercuEnvoiVideoDossier({ projectId, leadId }, c.moment, { type: c.type, forcer: true });
      if (!a.ok) {
        setMessage({ ok: false, texte: a.error });
        return;
      }
      const deja = a.dejaEnvoyee;
      const bloquant = a.raisons.filter((r) => !r.includes("forcer"));
      if (bloquant.length) {
        setMessage({ ok: false, texte: bloquant.join(" ") });
        return;
      }
      const texte = a.message ? ("texto" in a.message ? a.message.texto : `Courriel « ${a.message.sujet} »`) : "";
      const qui = `${a.destinataire.nom} par ${a.destinataire.canal === "SMS" ? "texto" : "courriel"} (${a.destinataire.adresse ?? "?"})`;
      if (!(await confirmer(`Envoyer « ${a.video?.titre ?? c.titre} » à ${qui}, ${a.quand} ?\n\n${texte}`))) return;
      if (deja && !(await confirmer(`Cette vidéo est déjà ${deja.statut === "PLANIFIE" ? "prévue" : "partie"} pour ce dossier. La renvoyer quand même ?`))) return;
      const r = await envoyerVideoDossier({ projectId, leadId }, c.moment, { type: c.type, forcer: !!deja });
      if (!r.ok) {
        setMessage({ ok: false, texte: r.error ?? "Erreur" });
        return;
      }
      setMessage({ ok: true, texte: r.planifie ? `Prévue pour ${new Date(r.planifie).toLocaleString("fr-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" })} (${r.a}).` : `Envoyée à ${r.a} par ${r.canal === "SMS" ? "texto" : "courriel"}.` });
      router.refresh();
    });
  };

  return (
    <div className="flex flex-wrap items-center gap-2 border-t pt-3">
      <select className="min-w-0 flex-1 rounded-md border border-input bg-background px-2 py-1.5 text-sm" value={cle} disabled={pending} onChange={(e) => setCle(e.target.value)} aria-label="Vidéo à envoyer">
        {choix.map((c) => (
          <option key={`${c.moment}:${c.type}`} value={`${c.moment}:${c.type}`}>
            {c.titre} ({LIBELLE_MOMENT[c.moment].toLowerCase()}, {LIBELLE_TYPE[c.type].toLowerCase()})
          </option>
        ))}
      </select>
      <button type="button" disabled={pending} onClick={envoyer} className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50">
        Envoyer maintenant
      </button>
      {message && <p className={`w-full text-xs ${message.ok ? "text-muted-foreground" : "text-destructive"}`}>{message.texte}</p>}
    </div>
  );
}
