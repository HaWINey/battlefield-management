import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";
import { LIBELLE_MOMENT, LIBELLE_TYPE } from "@/lib/videotheque/modele";
import { videosDuDossier } from "@/lib/videotheque/serveur";
import { EnvoyerVideo } from "./envoyer-video";
import { ReglageVideos } from "./reglage-videos";

const STATUT: Record<string, string> = { ENVOYE: "envoyée", EN_COURS: "en cours d'envoi", ECHEC: "échec", PLANIFIE: "prévue à 9 h" };
const CANAL: Record<string, string> = { SMS: "texto", EMAIL: "courriel" };

/**
 * Vidéothèque sur une fiche (projet ou lead) : type retenu, vidéos qui partiront et quand, vidéos parties (vues, %),
 * bouton « Envoyer maintenant » (confirmation). Composant SERVEUR : à monter tel quel, `<VideosClient projectId=… />`
 * ou `<VideosClient leadId=… />`.
 */
export async function VideosClient({ projectId, leadId }: { projectId?: string; leadId?: string }) {
  const d = await videosDuDossier({ projectId: projectId ?? null, leadId: projectId ? null : leadId ?? null });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">🎬 Vidéos au client</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-xs text-muted-foreground">
          Type de projet : <strong>{LIBELLE_TYPE[d.typeRetenu]}</strong>
          {d.type ? "" : " (inconnu, intérieur par défaut)"}.
        </p>
        {d.reglage.autoBloque && <p className="text-xs text-destructive">Envois automatiques bloqués : {d.reglage.autoBloque}</p>}
        <ReglageVideos projectId={projectId ?? null} leadId={projectId ? null : leadId ?? null} videosAuto={d.reglage.videosAuto} typeForce={d.reglage.typeForce} raisonType={d.reglage.raisonType} />
        <ul className="space-y-1">
          {d.prevus.map((p) => (
            <li key={p.moment}>
              <span className="font-medium">{LIBELLE_MOMENT[p.moment]} :</span>{" "}
              {p.titre ? <>« {p.titre} », {p.quand}</> : <span className="text-muted-foreground">aucune vidéo réglée (rien ne part)</span>}
            </li>
          ))}
        </ul>
        {d.envois.length > 0 && (
          <ul className="space-y-1 border-t pt-3">
            {d.envois.map((e) => (
              <li key={e.id} className={e.statut === "ECHEC" ? "text-destructive" : undefined}>
                « {e.titre} » ({LIBELLE_MOMENT[e.moment].toLowerCase()}) : {STATUT[e.statut] ?? e.statut} par {CANAL[e.canal] ?? e.canal} le {formatDateTime(e.quand)}
                {e.statut === "ECHEC" && e.erreur ? ` (${e.erreur})` : ""}
                {e.statut === "ENVOYE" && (
                  <span className="text-muted-foreground">
                    {" "}· {e.vues > 0 ? `vue ${e.vues} fois${e.progression > 0 ? `, jusqu'à ${e.progression} %` : ""}${e.derniereVueLe ? `, dernière fois ${formatDateTime(e.derniereVueLe)}` : ""}` : "pas encore vue"}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        <EnvoyerVideo projectId={projectId ?? null} leadId={projectId ? null : leadId ?? null} choix={d.choix} typeRetenu={d.typeRetenu} />
      </CardContent>
    </Card>
  );
}
