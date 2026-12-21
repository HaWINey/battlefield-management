import Link from "next/link";
import { Suspense } from "react";
import { requireRole } from "@/lib/session";
import { getIdentite } from "@/lib/organisation/parametres";
import { NomAssistant, libelleMessageIa } from "@/lib/organisation/voix";
import { compterARepondre, lireBoite } from "@/lib/messages/boite";
import { adresseBoite, estCanalAutre, lireFiltres, type CanalBoite, type FiltresBoite, type VueBoite } from "@/lib/messages/boite-logique";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { MarquerVu } from "@/components/pastilles";
import { EtatVide } from "@/components/ui/etat-vide";
import { ListeFils } from "./liste";
import { Fil } from "./fil";
import { ChargementAutres, ListeAutres } from "./autres";

type Params = { vue?: string; canal?: string; n?: string; lead?: string };

function Filtre({ href, actif, children }: { href: string; actif: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={actif ? "page" : undefined}
      className={cn(
        "rounded-md px-2.5 py-1 text-sm transition-colors",
        actif ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
    </Link>
  );
}

/**
 * L4-06 — Boîte « À répondre » (étape 1 de la boîte Messages ; L7-09 : Messenger, Instagram, partenaires, sous-traitants en
 * lecture avec lien vers l'écran d'origine, `autres.tsx`) : les fils des leads
 * triés par dernier message REÇU (HANDOFF en tête), filtres dans l'adresse (?vue=&canal=), fil à droite (?lead=).
 * Répondre = la boîte de conversation existante (envoi gardé) ; aucun chat IA dans l'interface (décision de l'admin).
 */
export default async function MessagesPage({ searchParams }: { searchParams: Params }) {
  await requireRole("SUPERADMIN", "ADMIN", "OFFICE");
  const filtres = lireFiltres(searchParams);
  const lead = typeof searchParams.lead === "string" && searchParams.lead.trim() ? searchParams.lead.trim() : null;
  const identite = await getIdentite();
  const nomIa = NomAssistant(identite.marque.operatrice);
  const [boite, aRepondre] = await Promise.all([lireBoite(filtres), compterARepondre()]);
  const maintenant = new Date();

  const VUES_AFFICHEES: { vue: VueBoite; libelle: string }[] = [
    { vue: "a-repondre", libelle: `À répondre (${aRepondre})` },
    { vue: "tous", libelle: "Tous" },
    { vue: "ia", libelle: `${nomIa} a la main` },
    { vue: "fermes", libelle: "Fermés" },
  ];
  const CANAUX_AFFICHES: { canal: CanalBoite; libelle: string }[] = [
    { canal: "tous", libelle: "Tous les canaux" },
    { canal: "texto", libelle: "Texto" },
    { canal: "courriel", libelle: "Courriel" },
    // L7-09 (vague 6) : lecture seulement, chaque ligne mène à l'écran où l'on répond.
    { canal: "messenger", libelle: "Messenger" },
    { canal: "instagram", libelle: "Instagram" },
    { canal: "partenaires", libelle: "Partenaires" },
    { canal: "sous-traitants", libelle: "Sous-traitants" },
  ];
  const autre = estCanalAutre(filtres.canal);
  // Les filtres repartent de la 1re page et gardent le fil ouvert.
  const vers = (f: Partial<FiltresBoite>) => adresseBoite({ vue: filtres.vue, canal: filtres.canal, ...f, lead });
  const retour = adresseBoite(filtres);

  return (
    <div>
      {/* L'ancien onglet Conversations de Clients n'existe plus : ouvrir la boîte vide aussi sa pastille. */}
      <MarquerVu cle="messages" />
      <MarquerVu cle="conversations" />
      <PageHeader
        title="Messages"
        eyebrow="Ventes"
        description={aRepondre === 0 ? "Personne n'attend de réponse." : `${aRepondre} conversation${aRepondre > 1 ? "s" : ""} attend${aRepondre > 1 ? "ent" : ""} une réponse.`}
      />

      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <nav aria-label="Vue" className="flex flex-wrap gap-1">
          {VUES_AFFICHEES.map((v) => (
            <Filtre key={v.vue} href={vers({ vue: v.vue })} actif={filtres.vue === v.vue}>{v.libelle}</Filtre>
          ))}
        </nav>
        <nav aria-label="Canal" className="flex flex-wrap gap-1">
          {CANAUX_AFFICHES.map((c) => (
            <Filtre key={c.canal} href={vers({ canal: c.canal })} actif={filtres.canal === c.canal}>{c.libelle}</Filtre>
          ))}
        </nav>
      </div>

      <div className="grid gap-4 lg:grid-cols-[380px_minmax(0,1fr)]">
        {/* Téléphone : la liste, ou le fil en plein écran quand un lead est ouvert. */}
        <section aria-label="Conversations" className={cn(lead && "hidden lg:block")}>
          {autre ? (
            <Suspense fallback={<ChargementAutres />}>
              <ListeAutres vue={filtres.vue} canal={filtres.canal} maintenant={maintenant} />
            </Suspense>
          ) : (
            <ListeFils fils={boite.fils} filtres={filtres} selection={lead} plus={boite.plus} total={boite.total} nomIa={nomIa} maintenant={maintenant} />
          )}
          {filtres.canal === "tous" && (
            <Suspense fallback={<ChargementAutres />}>
              <ListeAutres vue={filtres.vue} canal="tous" maintenant={maintenant} enTete />
            </Suspense>
          )}
        </section>
        <section aria-label="Conversation" className={cn(!lead && "hidden lg:block")}>
          {lead ? (
            <Fil leadId={lead} retour={retour} nomIa={nomIa} libelleIa={libelleMessageIa(identite.marque.operatrice)} />
          ) : (
            autre ? (
              <EtatVide cadre titre="Réponse dans l'écran d'origine" phrase="Messenger et Instagram : ChatbotX ; partenaires : Référencement ; sous-traitants : leur fiche. Rien n'est envoyé d'ici." />
            ) : (
              <EtatVide cadre titre="Choisis une conversation" phrase="Le fil s'ouvre ici, avec la boîte de réponse." />
            )
          )}
        </section>
      </div>
    </div>
  );
}
