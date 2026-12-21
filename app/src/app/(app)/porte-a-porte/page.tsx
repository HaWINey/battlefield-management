/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T3.2, T3.3, T5.1, T5.1b, §9 iPad ; chantier F) — /porte-a-porte (ADMIN,
 * OFFICE) : poste de commande du porte-à-porte. Tuiles du jour (portes, contacts, RDV, vendeurs en quart), puis la
 * carte de gestion (couleur des épingles au choix, ciblage par valeur, couches, fiche d'une porte).
 * Garde de la fonction porte_a_porte : layout de /porte-a-porte.
 */
import { DoorOpen, MessageCircle, CalendarCheck, Users } from "lucide-react";
import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { prismaOrg } from "@/lib/organisation/db";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/page-header";
import { statsPap } from "@/lib/pap/stats";
import { statutsDe } from "@/lib/pap/statuts";
import { listerTerritoires } from "@/lib/pap/territoires";
import { PosteCarte } from "@/components/pap/gestion/poste-carte";

export const metadata = { title: "Porte-à-porte" };
export const dynamic = "force-dynamic";

const aujourdhuiQc = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());

export default async function PagePorteAPorte() {
  await requireRole("ADMIN", "OFFICE");
  const orgId = await getOrgId();
  const { db } = await prismaOrg();
  const jour = aujourdhuiQc();
  const [stats, enQuart, nbVendeurs, statuts, categories, territoires, projets] = await Promise.all([
    statsPap(orgId, { debut: jour, fin: jour, groupe: "total" }),
    db.quartPap.count({ where: { fin: null } }),
    prisma.membership.count({ where: { organizationId: orgId, role: "VENDEUR_PAP", actif: true } }),
    statutsDe(orgId, true),
    db.categorieTravaux.findMany({ where: { actif: true }, orderBy: { ordre: "asc" }, select: { code: true, libelle: true, couleur: true } }),
    listerTerritoires(orgId),
    db.project.findMany({ where: { lat: { not: null }, lng: { not: null }, status: { not: "ANNULE" } }, select: { id: true, name: true, lat: true, lng: true, status: true }, take: 2000 }),
  ]);
  const k = stats?.lignes[0];
  return (
    <div>
      <PageHeader
        eyebrow="Porte-à-porte"
        title="Poste de commande"
        description="Carte de l'équipe et des portes : couleur au choix, ciblage par valeur au rôle, fiches en lecture."
        stats={[
          { label: "Portes aujourd'hui", valeur: k?.portes ?? 0, icone: <DoorOpen />, detail: `${k?.cognages ?? 0} cognage(s)` },
          { label: "Contacts", valeur: k?.contacts ?? 0, icone: <MessageCircle />, detail: k?.tauxContact != null ? `${Math.round(k.tauxContact * 100)} % des cognages` : "aucun cognage" },
          { label: "RDV", valeur: k?.rdv ?? 0, icone: <CalendarCheck />, positif: (k?.rdv ?? 0) > 0, href: "/porte-a-porte/statistiques" },
          { label: "Vendeurs en quart", valeur: enQuart, icone: <Users />, detail: `sur ${nbVendeurs} vendeur(s)`, href: "/porte-a-porte/equipe" },
        ]}
      />
      <PosteCarte
        statuts={statuts.map((s) => ({ code: s.code, libelle: s.libelle, couleur: s.couleur }))}
        categories={categories}
        territoires={territoires.map((t) => ({ id: t.id, nom: t.nom, couleur: t.couleur, polygone: t.polygone as GeoJSON.Polygon }))}
        chantiers={projets.map((p) => ({ id: p.id, nom: p.name, lat: p.lat!, lng: p.lng!, statut: p.status }))}
      />
    </div>
  );
}
