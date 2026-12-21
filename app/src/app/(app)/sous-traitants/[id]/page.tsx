import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Globe, Mail, Phone } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { formatDateShort } from "@/lib/utils";
import { statutReferencement } from "@/lib/sous-traitants/specialites";
import { SousTraitantForm } from "../soustraitant-form";
import { EchangesPrix } from "../echanges-prix";
import { donneesCarteSousTraitant } from "@/lib/portail/operatrice";
import { PortailCarte } from "./portail-carte";
import { getIdentite } from "@/lib/organisation/parametres";
import { telephoneAffiche } from "@/lib/telephone-affiche";

export const dynamic = "force-dynamic";

// Libellés recopiés ici : une constante d'un fichier « use client » importée par une page serveur plante (CLAUDE.md, pièges).
const STATUT_LABEL: Record<string, string> = { NOUVEAU: "Nouveau", RENCONTRE: "Rencontré", ACTIF: "Actif", INACTIF: "Inactif" };
const GAMME: Record<string, string> = { ECONOMIQUE: "Économique", MILIEU: "Milieu de gamme", HAUT_DE_GAMME: "Haut de gamme" };

function Ligne({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-2 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

/** Fiche d'un sous-traitant (clic sur son nom dans la liste) : infos, référencement, prix, documents, échanges. */
export default async function SousTraitantPage({ params }: { params: { id: string } }) {
  const { db } = await prismaOrg();
  await requireRole("ADMIN", "OFFICE");
  const st = await db.sousTraitant.findUnique({
    where: { id: params.id },
    include: { referrer: { select: { statut: true, emailOptOut: true, derniereReponseAt: true, ententes: { select: { statut: true } } } } },
  });
  if (!st) notFound();
  const portail = await donneesCarteSousTraitant(st.id);
  const { referrer, ...fiche } = st;
  const ref = referrer ? statutReferencement(referrer) : null;
  const date = (d: Date | null) => (d ? formatDateShort(d.toISOString()) : "—");

  return (
    <div className="space-y-6">
      <Link href="/sous-traitants" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Sous-traitants
      </Link>

      <section className="rounded-lg border bg-card p-5">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-bold tracking-tight">{st.nom}</h1>
            <p className="text-sm text-muted-foreground">
              {st.specialite}
              {st.ville ? ` · ${st.ville}` : ""}
              {st.gamme ? ` · ${GAMME[st.gamme] ?? st.gamme}` : ""}
            </p>
          </div>
          <SousTraitantForm sousTraitant={fiche} />
        </div>
        {st.descriptionService && <p className="mt-3 text-sm italic">« {st.descriptionService} »</p>}
        <dl className="mt-4 divide-y">
          <Ligne label="Personne-contact">{st.contactNom ?? "—"}</Ligne>
          <Ligne label="Téléphone">{st.phone ? <a href={`tel:${st.phone}`} className="inline-flex items-center gap-1 text-primary hover:underline"><Phone className="h-3.5 w-3.5" />{telephoneAffiche(st.phone)}</a> : "—"}</Ligne>
          <Ligne label="Courriel">{st.email ? <a href={`mailto:${st.email}`} className="inline-flex items-center gap-1 text-primary hover:underline"><Mail className="h-3.5 w-3.5" />{st.email}</a> : "—"}</Ligne>
          <Ligne label="Site web">{st.website ? <a href={st.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline"><Globe className="h-3.5 w-3.5" />{st.website}</a> : "—"}</Ligne>
          {(st.facebook || st.instagram || st.linkedin) && (
            <Ligne label="Réseaux">
              <span className="flex flex-wrap gap-3">
                {st.facebook && <a href={st.facebook} target="_blank" rel="noreferrer" className="text-primary hover:underline">Facebook</a>}
                {st.instagram && <a href={st.instagram} target="_blank" rel="noreferrer" className="text-primary hover:underline">Instagram</a>}
                {st.linkedin && <a href={st.linkedin} target="_blank" rel="noreferrer" className="text-primary hover:underline">LinkedIn</a>}
              </span>
            </Ligne>
          )}
          <Ligne label="Statut">{STATUT_LABEL[st.statut] ?? st.statut}{st.emailOptOut ? " · désabonné des courriels" : ""}</Ligne>
          <Ligne label="Référencement">{ref ? ref.label : "Pas dans le programme"}</Ligne>
          <Ligne label="Demande de prix">
            {st.demandePrixAt ? `envoyée le ${date(st.demandePrixAt)}` : "pas encore envoyée"}
            {st.derniereReponseAt ? ` · réponse le ${date(st.derniereReponseAt)}` : ""}
            {st.formulairePrixAt ? ` · formulaire rempli le ${date(st.formulairePrixAt)}` : ""}
          </Ligne>
          {st.appelPrevuAt && (
            <Ligne label="Appel prévu">
              📞 {new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "full", timeStyle: "short" }).format(st.appelPrevuAt)} (dans le calendrier)
            </Ligne>
          )}
          <Ligne label="Dernier contact">{date(st.dernierContactAt)}{st.rappelContactAt ? ` · relance le ${date(st.rappelContactAt)}` : ""}</Ligne>
          {st.tarifs && <Ligne label="Tarifs (notes)"><span className="whitespace-pre-wrap">{st.tarifs}</span></Ligne>}
          {st.notes && <Ligne label="Notes"><span className="whitespace-pre-wrap">{st.notes}</span></Ligne>}
        </dl>
      </section>

      <section className="rounded-lg border bg-card p-5">
        <h2 className="mb-3 text-lg font-semibold">Portail et conformité</h2>
        <PortailCarte sousTraitantId={st.id} contactNom={st.contactNom} courriel={st.email} {...portail} />
      </section>

      <section className="rounded-lg border bg-card p-5">
        <h2 className="mb-3 text-lg font-semibold">Prix, documents et échanges</h2>
        <EchangesPrix id={st.id} nom={st.nom} enLigne boiteCourriel={(await getIdentite()).courriel} />
      </section>
    </div>
  );
}
