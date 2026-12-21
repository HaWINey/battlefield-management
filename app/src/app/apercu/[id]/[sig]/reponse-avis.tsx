"use client";

import { useState } from "react";

type Choix = "APPROUVEE" | "CHANGEMENTS";

/** Les deux boutons d'avis + commentaire ; on peut changer d'avis (la dernière réponse compte). */
export function ReponseAvis({ action, dejaRepondu, commentaire: initial, telephone, telLien }: { action: string; dejaRepondu: Choix | null; commentaire: string; telephone: string; telLien: string }) {
  const [repondu, setRepondu] = useState<Choix | null>(dejaRepondu);
  const [choix, setChoix] = useState<Choix | null>(null);
  const [commentaire, setCommentaire] = useState(initial);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState<string | null>(null);

  async function envoyer(c: Choix) {
    setEnvoi(true);
    setErreur(null);
    try {
      const res = await fetch(action, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ choix: c, commentaire }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Un pépin est survenu. Réessayez ou appelez-nous au ${telephone}.`);
      setRepondu(c);
      setChoix(null);
    } catch (e) {
      setErreur((e as Error).message);
    } finally {
      setEnvoi(false);
    }
  }

  if (repondu && !choix) {
    return (
      <section className="rounded-md border border-border bg-card p-5" role="status">
        <p className="text-lg font-semibold">Merci, c&apos;est noté !</p>
        <p className="mt-1 text-sm">
          {repondu === "APPROUVEE" ? "On finalise votre soumission dans cette direction. Vous la recevrez bientôt." : "On ajuste la proposition selon vos commentaires et on vous revient."}
        </p>
        <button type="button" className="mt-3 text-sm text-primary underline" onClick={() => setChoix(repondu)}>Changer ma réponse</button>
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-md border border-border bg-card p-5">
      <h2 className="text-lg font-semibold">Qu&apos;en pensez-vous ?</h2>
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" disabled={envoi} onClick={() => envoyer("APPROUVEE")} className="rounded-md bg-primary px-4 py-3 font-semibold text-primary-foreground disabled:opacity-60">
          J&apos;aime cette direction
        </button>
        <button type="button" disabled={envoi} onClick={() => setChoix("CHANGEMENTS")} className="rounded-md border border-border px-4 py-3 font-semibold disabled:opacity-60">
          J&apos;aimerais des changements
        </button>
      </div>
      {choix === "CHANGEMENTS" && (
        <div className="space-y-2">
          <label htmlFor="avis-commentaire" className="text-sm font-medium">Qu&apos;aimeriez-vous changer ?</label>
          <textarea id="avis-commentaire" rows={4} maxLength={2000} value={commentaire} onChange={(e) => setCommentaire(e.target.value)}
            className="w-full rounded-md border border-border bg-background p-3 text-sm" placeholder="Ex. : un comptoir plus foncé, garder le plancher actuel…" />
          <button type="button" disabled={envoi || !commentaire.trim()} onClick={() => envoyer("CHANGEMENTS")} className="rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground disabled:opacity-60">
            {envoi ? "Envoi…" : "Envoyer mes commentaires"}
          </button>
        </div>
      )}
      {choix !== "CHANGEMENTS" && (
        <div className="space-y-1">
          <label htmlFor="avis-mot" className="text-sm text-muted-foreground">Un commentaire (facultatif)</label>
          <textarea id="avis-mot" rows={2} maxLength={2000} value={commentaire} onChange={(e) => setCommentaire(e.target.value)} className="w-full rounded-md border border-border bg-background p-3 text-sm" />
        </div>
      )}
      {erreur && <p className="text-sm text-red-700" role="alert">{erreur}</p>}
      <p className="text-xs text-muted-foreground">Des questions ? Appelez-nous au <a href={telLien} className="underline">{telephone}</a>.</p>
    </section>
  );
}
