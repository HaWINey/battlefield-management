"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LIBELLE_MOMENT, LIBELLE_TYPE, MESSAGES_DEFAUT, MOMENTS_MESSAGES, MOMENTS_VIDEO, TITRE_DEFAUT, TYPES_PROJET_VIDEO, type CaseVideo, type MessagesVideotheque, type MomentVideo, type StatsCase, type TypeProjetVideo, type VersionCase } from "@/lib/videotheque/modele";
import { enregistrerCaseVideo, enregistrerDelaiVideo, enregistrerMessagesVideo, restaurerCaseVideo } from "./videotheque-actions";
import { televerserParJeton, typeDuFichier } from "@/lib/fichiers/televersement-client";
import type { FichierChoix } from "./ia-leads-manager";
import { confirmer as demanderConfirmation } from "@/components/ui/confirmation";

const AIDE_MOMENT: Record<MomentVideo, string> = {
  AVANT_RENCONTRE: "Lien joint au rappel de 24 h d'une première visite de lead.",
  AVANT_TRAVAUX: "Envoyée au client quelques jours ouvrables avant le début prévu du projet (date confirmée), une seule fois.",
  APRES_TRAVAUX: "Envoyée au client quelques jours ouvrables après le passage à « Terminé », une fois les déficiences fermées, une seule fois.",
};

const champ = "w-full rounded-md border border-input bg-background px-3 py-2 text-sm disabled:opacity-50";
const LIEN = "__lien__";

function Case({ moment, type, valeur, videos, images, stats, versions }: { moment: MomentVideo; type: TypeProjetVideo; valeur: CaseVideo | null; videos: FichierChoix[]; images: FichierChoix[]; stats?: StatsCase; versions: VersionCase[] }) {
  const router = useRouter();
  const [source, setSource] = useState(valeur?.documentId ?? (valeur?.url ? LIEN : ""));
  const [url, setUrl] = useState(valeur?.url ?? "");
  const [poster, setPoster] = useState(valeur?.posterId ?? "");
  const [titre, setTitre] = useState(valeur?.titre ?? TITRE_DEFAUT[moment]);
  const [actif, setActif] = useState(!!valeur?.actif);
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  // Fichiers téléversés ici même : ajoutés aux listes sans attendre le rechargement de la page.
  const [ajoutes, setAjoutes] = useState<{ videos: FichierChoix[]; images: FichierChoix[] }>({ videos: [], images: [] });
  const [envoi, setEnvoi] = useState<number | null>(null);
  const [survol, setSurvol] = useState(false);
  const [voirHistorique, setVoirHistorique] = useState(false);
  const occupe = pending || envoi !== null;
  const nomDe = (id: string | null) => (id ? ([...ajoutes.videos, ...videos].find((f) => f.id === id)?.nom ?? "vidéo de Fichiers") : null);

  const retirer = async () => {
    if (!(await demanderConfirmation("Retirer la vidéo de cette case ? Rien ne partira plus pour ce cas (l'ancienne vidéo reste dans l'historique)."))) return;
    start(async () => {
      setMessage(null);
      const r = await enregistrerCaseVideo(moment, type, { documentId: "", url: "", posterId: "", titre, actif: false });
      setMessage(r.ok ? { ok: true, texte: "Vidéo retirée." } : { ok: false, texte: r.error ?? "Erreur" });
      if (r.ok) {
        setSource("");
        setActif(false);
        router.refresh();
      }
    });
  };

  const restaurer = async (v: VersionCase) => {
    if (!(await demanderConfirmation(`Remettre la version remplacée le ${v.le.slice(0, 16).replace("T", " ")} par ${v.par} ? Rien n'est envoyé.`))) return;
    start(async () => {
      setMessage(null);
      const r = await restaurerCaseVideo(moment, type, v.id);
      setMessage(r.ok ? { ok: true, texte: "Version remise." } : { ok: false, texte: r.error ?? "Erreur" });
      if (r.ok) {
        setSource(v.avant?.documentId ?? (v.avant?.url ? LIEN : ""));
        setUrl(v.avant?.url ?? "");
        setPoster(v.avant?.posterId ?? "");
        setTitre(v.avant?.titre ?? TITRE_DEFAUT[moment]);
        setActif(!!v.avant?.actif);
        router.refresh();
      }
    });
  };

  /** Même chemin que le connecteur : préparer → lien à usage unique → confirmer (vidéo vérifiée, image d'aperçu tirée). */
  const deposer = async (fichier: File | undefined) => {
    if (!fichier || occupe) return;
    if (!typeDuFichier(fichier).startsWith("video/")) {
      setMessage({ ok: false, texte: "Déposez une vidéo MP4 ou MOV." });
      return;
    }
    setMessage(null);
    setEnvoi(0);
    const r = await televerserParJeton(fichier, setEnvoi);
    setEnvoi(null);
    if (!r.ok) {
      setMessage({ ok: false, texte: r.error });
      return;
    }
    const apercu = r.posterId;
    setAjoutes((a) => ({ videos: [{ id: r.documentId, nom: r.nom }, ...a.videos], images: apercu ? [{ id: apercu, nom: `${r.nom} (aperçu)` }, ...a.images] : a.images }));
    setSource(r.documentId);
    setPoster(apercu ?? "");
    setMessage({ ok: true, texte: "Vidéo téléversée. Vérifiez le titre, puis Enregistrer : rien ne change avant." });
  };

  const enregistrer = () =>
    start(async () => {
      setMessage(null);
      const estLien = source === LIEN;
      const r = await enregistrerCaseVideo(moment, type, { documentId: estLien ? "" : source, url: estLien ? url : "", posterId: estLien ? "" : poster, titre, actif });
      if (!r.ok) {
        setMessage({ ok: false, texte: r.error ?? "Erreur" });
        return;
      }
      setMessage({ ok: true, texte: actif ? "Enregistré : cette vidéo partira." : "Enregistré : rien ne part pour ce cas." });
      router.refresh();
    });

  return (
    <div
      className={`space-y-2 rounded-md border p-3 ${survol ? "border-primary bg-primary/5" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setSurvol(true); }}
      onDragLeave={() => setSurvol(false)}
      onDrop={(e) => { e.preventDefault(); setSurvol(false); void deposer(e.dataTransfer.files?.[0]); }}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{LIBELLE_TYPE[type]}</p>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={actif} disabled={pending} onChange={(e) => setActif(e.target.checked)} />
          Active
        </label>
      </div>
      {valeur?.documentId && source === valeur.documentId && (
        <video src={`/api/files/${valeur.documentId}`} poster={valeur.posterId ? `/api/files/${valeur.posterId}` : undefined} controls playsInline preload="metadata" className="mx-auto block max-h-64 rounded-md bg-foreground" />
      )}
      {stats && (
        <p className="text-xs text-muted-foreground">
          90 derniers jours : {stats.envois} envoi{stats.envois > 1 ? "s" : ""}{stats.envois ? `, ${stats.vus} vue${stats.vus > 1 ? "s" : ""}, visionnement moyen ${stats.progressionMoyenne} %` : ""}
        </p>
      )}
      <select className={champ} value={source} disabled={pending} onChange={(e) => setSource(e.target.value)} aria-label="Vidéo">
        <option value="">Aucune vidéo (rien n'est envoyé)</option>
        {[...ajoutes.videos, ...videos].map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}
        <option value={LIEN}>Lien externe (YouTube…)</option>
      </select>
      {source === LIEN && <input className={champ} type="url" placeholder="https://…" value={url} disabled={pending} onChange={(e) => setUrl(e.target.value)} aria-label="Lien de la vidéo" />}
      {source && source !== LIEN && (
        <select className={champ} value={poster} disabled={pending} onChange={(e) => setPoster(e.target.value)} aria-label="Image d'aperçu">
          <option value="">Sans image d'aperçu</option>
          {[...ajoutes.images, ...images].map((f) => <option key={f.id} value={f.id}>{f.nom}</option>)}
        </select>
      )}
      <label className="block cursor-pointer rounded-md border border-dashed border-input px-3 py-2 text-center text-xs text-muted-foreground hover:bg-muted">
        {envoi !== null ? `Envoi en cours : ${Math.round(envoi * 100)} %` : "Glissez une vidéo ici, ou cliquez pour la choisir (MP4 ou MOV, 300 Mo au plus)"}
        <input type="file" accept="video/mp4,video/quicktime,.mp4,.mov" className="sr-only" disabled={occupe} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void deposer(f); }} />
      </label>
      <input className={champ} value={titre} maxLength={120} disabled={pending} onChange={(e) => setTitre(e.target.value)} placeholder="Titre montré au client" aria-label="Titre" />
      <div className="flex items-center gap-3">
        <button type="button" disabled={occupe} onClick={enregistrer} className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50">
          Enregistrer
        </button>
        {(valeur?.documentId || valeur?.url) && (
          <button type="button" disabled={occupe} onClick={retirer} className="rounded-md border border-input px-3 py-1.5 text-sm hover:bg-muted disabled:opacity-50">
            Retirer
          </button>
        )}
        {versions.length > 0 && (
          <button type="button" onClick={() => setVoirHistorique((v) => !v)} className="text-xs text-muted-foreground underline">
            Historique ({versions.length})
          </button>
        )}
        {message && <p className={message.ok ? "text-xs text-muted-foreground" : "text-xs text-destructive"}>{message.texte}</p>}
      </div>
      {voirHistorique && (
        <ul className="space-y-1 border-t pt-2 text-xs">
          {versions.map((v) => (
            <li key={v.id} className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">{v.le.slice(0, 16).replace("T", " ")}, {v.par} :</span>
              <span>avant, {v.avant ? `« ${v.avant.titre} » (${v.avant.url ? "lien" : nomDe(v.avant.documentId)}, ${v.avant.actif ? "active" : "inactive"})` : "case vide"}</span>
              <button type="button" disabled={occupe} onClick={() => restaurer(v)} className="underline disabled:opacity-50">
                Remettre
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Delai({ valeur, apres, moment }: { valeur: number; apres: number; moment: "AVANT_TRAVAUX" | "APRES_TRAVAUX" }) {
  const router = useRouter();
  const [jours, setJours] = useState(String(moment === "AVANT_TRAVAUX" ? valeur : apres));
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const enregistrer = () =>
    start(async () => {
      const r = moment === "AVANT_TRAVAUX" ? await enregistrerDelaiVideo(Number(jours), apres) : await enregistrerDelaiVideo(valeur, Number(jours));
      setMessage(r.ok ? "Enregistré." : r.error ?? "Erreur");
      if (r.ok) router.refresh();
    });
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span>Envoyer</span>
      <input className="w-16 rounded-md border border-input bg-background px-2 py-1 text-sm" type="number" min={0} max={moment === "AVANT_TRAVAUX" ? 20 : 7} value={jours} disabled={pending} onChange={(e) => setJours(e.target.value)} aria-label="Jours ouvrables" />
      <span>{moment === "AVANT_TRAVAUX" ? "jours ouvrables avant le début des travaux" : "jours ouvrables après le passage à « Terminé »"}</span>
      <button type="button" disabled={pending} onClick={enregistrer} className="rounded-md border border-input px-3 py-1 text-sm hover:bg-muted disabled:opacity-50">OK</button>
      {message && <span className="text-xs text-muted-foreground">{message}</span>}
    </div>
  );
}

/** Textes des vidéos de projet : {prenom}, {lien} (obligatoire), {signature}. Jamais de montant (refusé). */
function Messages({ messages }: { messages: MessagesVideotheque }) {
  const router = useRouter();
  const [textes, setTextes] = useState<MessagesVideotheque>(messages);
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const enregistrer = () =>
    start(async () => {
      const r = await enregistrerMessagesVideo(textes);
      setMessage(r.ok ? { ok: true, texte: "Textes enregistrés." } : { ok: false, texte: r.error ?? "Erreur" });
      if (r.ok) router.refresh();
    });
  return (
    <div className="space-y-2 border-t pt-4">
      <p className="text-sm font-semibold">Textes des messages</p>
      <p className="text-xs text-muted-foreground">
        {"{prenom}"} = prénom du client, {"{lien}"} = page de la vidéo (obligatoire), {"{signature}"} = signature. Le courriel reprend le même texte avec l&apos;image d&apos;aperçu. Jamais de montant. « Avant la rencontre » garde son texte.
      </p>
      {MOMENTS_MESSAGES.map((m) => (
        <label key={m} className="block space-y-1 text-sm">
          <span>{LIBELLE_MOMENT[m]}</span>
          <textarea className={champ} rows={3} maxLength={480} value={textes[m]} disabled={pending} onChange={(e) => setTextes((t) => ({ ...t, [m]: e.target.value }))} />
          {textes[m] !== MESSAGES_DEFAUT[m] && (
            <button type="button" className="text-xs text-muted-foreground underline" onClick={() => setTextes((t) => ({ ...t, [m]: MESSAGES_DEFAUT[m] }))}>
              Remettre le texte par défaut
            </button>
          )}
        </label>
      ))}
      <div className="flex items-center gap-3">
        <button type="button" disabled={pending} onClick={enregistrer} className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50">
          Enregistrer les textes
        </button>
        {message && <p className={message.ok ? "text-xs text-muted-foreground" : "text-xs text-destructive"}>{message.texte}</p>}
      </div>
    </div>
  );
}

/**
 * Vidéothèque (Réglages → Disponibilités) : tableau moment × type de projet. Type d'un dossier : type de la soumission
 * ou de l'estimation, sinon type de travaux du lead, sinon secteur du projet ; inconnu = intérieur.
 */
export function VideothequeManager({ cases, joursAvantDebut, joursApresFin, videos, images, stats, historique, messages }: {
  cases: Partial<Record<string, CaseVideo>>;
  joursAvantDebut: number;
  joursApresFin: number;
  videos: FichierChoix[];
  images: FichierChoix[];
  stats: Partial<Record<string, StatsCase>>;
  historique: Partial<Record<string, VersionCase[]>>;
  messages: MessagesVideotheque;
}) {
  return (
    <Card>
      <CardHeader><CardTitle>Vidéothèque</CardTitle></CardHeader>
      <CardContent className="space-y-5">
        <p className="text-sm text-muted-foreground">
          Quelle vidéo part au client, selon le moment et le type de projet (intérieur ou terrassement / extérieur ; type inconnu = intérieur). Texto court ou
          courriel sur le canal principal du client, jamais de prix, jamais entre 20 h et 9 h. Une case vide ou inactive : rien n'est envoyé pour ce cas.
          Glissez une vidéo dans une case pour la téléverser (dossier « Vidéothèque » de Fichiers) ; la fiche du lead ou du projet montre ce qui est parti et combien de fois c'est vu.
        </p>
        {MOMENTS_VIDEO.map((m) => (
          <div key={m} className="space-y-2">
            <p className="text-sm font-semibold">{LIBELLE_MOMENT[m]}</p>
            <p className="text-xs text-muted-foreground">{AIDE_MOMENT[m]}</p>
            {m !== "AVANT_RENCONTRE" && <Delai valeur={joursAvantDebut} apres={joursApresFin} moment={m} />}
            <div className="grid gap-3 md:grid-cols-2">
              {TYPES_PROJET_VIDEO.map((t) => (
                <Case key={t} moment={m} type={t} valeur={cases[`${m}:${t}`] ?? null} videos={videos} images={images} stats={stats[`${m}:${t}`]} versions={historique[`${m}:${t}`] ?? []} />
              ))}
            </div>
          </div>
        ))}
        <Messages messages={messages} />
      </CardContent>
    </Card>
  );
}
