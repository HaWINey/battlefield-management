import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { getOrgId } from "@/lib/organisation/contexte";
import { getIdentite } from "@/lib/organisation/parametres";
import { lireBrandKit } from "@/lib/marque/brandkit";
import { urlFichierMarque } from "@/lib/marque/serveur";
import type { Proposition } from "@/lib/marque/extraction";
import { EditeurMarque } from "@/app/(app)/parametres/marque/editeur";

/**
 * Onglet Image de marque de l'organisation active (module 13 T13.7) : guide → proposition de l'IA → validation.
 * Les valeurs sont inscrites au magasin « Enregistrer tout » ; logos et polices s'enregistrent dès le dépôt.
 */
export default async function SectionMarque() {
  await requireRole("ADMIN");
  const org = await getOrgId();
  const [kit, identite] = await Promise.all([lireBrandKit(org), getIdentite(org)]);
  const m = identite.marque;
  const extraction = (kit?.extractionIa ?? null) as { le?: string; proposition?: Proposition; erreurIa?: string | null } | null;
  return (
    <div className="space-y-8">
      <PageHeader
        title="Image de marque"
        description="Logo, couleurs, polices et ton : appliqués à l'application, aux PDF, aux courriels et aux pages publiques de votre entreprise."
      />
      <EditeurMarque
        operatrice={m.operatrice}
        nom={identite.nom}
        valeurs={{
          couleurPrimaire: m.primaire,
          couleurSecondaire: kit?.couleurSecondaire ?? "",
          couleurAccent: kit?.couleurAccent ?? "",
          couleurTexteSurPrimaire: kit?.couleurTexteSurPrimaire ?? "auto",
          policeTitres: kit?.policeTitres ?? "",
          policeTexte: kit?.policeTexte ?? "",
          rayonBordure: kit?.rayonBordure ?? "",
          tonCommunication: kit?.tonCommunication ?? "",
          signatureCourriel: kit?.signatureCourriel ?? identite.signature,
        }}
        fichiers={{
          logo: urlFichierMarque(m, "logo"),
          "logo-sombre": urlFichierMarque(m, "logo-sombre"),
          icone: urlFichierMarque(m, "icone"),
        }}
        logosIntegres={m.logosIntegres}
        valideLe={kit?.valideLe?.toISOString() ?? null}
        extraction={extraction?.proposition ? { proposition: extraction.proposition, erreurIa: extraction.erreurIa ?? null, le: extraction.le ?? null } : null}
      />
    </div>
  );
}
