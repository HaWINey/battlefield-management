/**
 * Aperçu du courriel et du texto que le client reçoit avec sa soumission — RIEN n'est envoyé ici. Composant d'affichage
 * seul (sans état, sans accès serveur) : la page /devis/[id]/courriel et le panneau « Prêt à envoyer » (L4-10) le
 * montrent avec les données de `donneesApercuEnvoi` (même texte que l'envoi réel).
 */
import { telephoneAffiche } from "@/lib/telephone-affiche";

export interface DonneesApercuEnvoi {
  email: string | null;
  phone: string | null;
  sujet: string;
  /** HTML du courriel (gabarit de l'entreprise). */
  html: string;
  /** Texto quand le courriel part aussi (il le mentionne). */
  texto: string;
  /** Texto quand le courriel ne part pas. */
  textoSansCourriel: string;
  lien: string;
}

export function ApercuEnvoi({ d, courriel = true, texto = true }: { d: DonneesApercuEnvoi; courriel?: boolean; texto?: boolean }) {
  const page = `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"></head><body style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#1f1c24;margin:16px;line-height:1.5">${d.html}</body></html>`;
  return (
    <div className="space-y-4">
      {courriel && (
        <section className="overflow-hidden rounded-lg border bg-card" data-apercu-courriel>
          <dl className="grid grid-cols-[5rem_1fr] gap-x-3 gap-y-1 border-b p-3 text-sm">
            <dt className="text-muted-foreground">À</dt><dd>{d.email ?? <span className="text-destructive">aucun courriel au dossier : le courriel ne partira pas</span>}</dd>
            <dt className="text-muted-foreground">Objet</dt><dd className="font-medium">{d.sujet}</dd>
          </dl>
          <iframe title="Aperçu du courriel" sandbox="allow-popups" srcDoc={page} className="h-[26rem] w-full bg-white" />
        </section>
      )}
      {texto && (
        <section className="rounded-lg border bg-card p-3 text-sm" data-apercu-texto>
          <p className="mb-2 text-muted-foreground">Texto {d.phone ? <>au {telephoneAffiche(d.phone)}</> : <span className="text-destructive">: aucun téléphone au dossier, le texto ne partira pas</span>}</p>
          <p className="max-w-md whitespace-pre-wrap rounded-2xl bg-muted px-3 py-2">{courriel && d.email ? d.texto : d.textoSansCourriel}</p>
        </section>
      )}
      <p className="break-all text-sm">Page que le client ouvre avec le lien : <a href={d.lien} target="_blank" rel="noreferrer" className="text-primary underline">{d.lien}</a></p>
    </div>
  );
}
