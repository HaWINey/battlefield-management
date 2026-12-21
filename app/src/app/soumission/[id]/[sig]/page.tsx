import { createHash } from "node:crypto";
import { cheminConceptionSignee, libelleConceptionSignee } from "@/lib/configurateur-3d/serveur/signature";
import { notFound } from "next/navigation";
import { CheckCircle2, Download } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { verifyQuoteToken } from "@/lib/public-link";
import { formatCAD, formatDate } from "@/lib/utils";
import { GABARITS, typeEffectif } from "@/lib/soumission-types";
import { SignForm } from "./sign-form";
import { CompteurVue } from "./compteur-vue";
import { ActionsPdf } from "./actions-pdf";
import { modeSignature } from "@/lib/soumission-choix";
import { affichagePrixEffectif } from "@/lib/soumission-affichage-prix";
import { offreRabais } from "@/lib/soumission-rabais";
import { phraseVersements, versementsDe } from "@/lib/soumission-versements";
import { telephoneSoumission } from "@/lib/soumission-identite";
import { lienTelephone } from "@/lib/organisation/identite";
import { getIdentite } from "@/lib/organisation/parametres";
import localFont from "next/font/local";
import type { CSSProperties } from "react";
import { LOGO_SVG, LOGO_VIEWBOX } from "../../marque/logo";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { pageIndisponible } from "@/components/organisation/page-indisponible";
import { lavis, paletteInfolettre, type Marque } from "@/lib/marque/marque";
import { themeDeLOrganisation, urlFichierMarque } from "@/lib/marque/serveur";
import { StyleMarque } from "@/components/marque/style-marque";
import { getQuotePdfBuffer } from "@/lib/pdf/render-quote";
import { nombrePagesPdf } from "@/lib/pdf-images";
import { chargerContrat, type EtatContrat } from "@/lib/contrat/service";
import { chargerEtatSignable, messageNonSignable, type EtatSignable } from "@/lib/soumissions/signable";
import { journal } from "@/lib/journal";
import { avecChoixParRoles, contexteOptions, montantsSelection, reglesPubliques, selectionInitiale } from "@/lib/soumissions/selection-publique";
import { contratHtml } from "@/lib/contrat/rendu-html";
import { lireConception } from "@/lib/configurateur-3d/conception-soumission";
import { ConceptionSignature } from "./conception-signature";

/** Montserrat (OFL), la police du site public — même fichier que le site. */
const montserrat = localFont({ src: "../../marque/montserrat-var.woff2", weight: "100 900", display: "swap", variable: "--font-marque" });

/**
 * Identité visuelle du site public de l’entreprise : papier blanc chaud, encre quasi noire, couleur du logo.
 * Les variables du thème du CRM sont remplacées sur cette page seulement : les composants (formulaire de signature)
 * prennent les couleurs du site sans être modifiés.
 */
const THEME_OPERATRICE = {
  "--background": "30 29% 97%", "--foreground": "340 6% 10%", "--card": "0 0% 100%", "--card-foreground": "340 6% 10%",
  "--popover": "0 0% 100%", "--popover-foreground": "340 6% 10%", "--primary": "345 51% 46%", "--primary-foreground": "30 29% 97%", "--primary-texte": "345 51% 46%",
  "--secondary": "17 24% 94%", "--secondary-foreground": "340 6% 10%", "--muted": "17 24% 94%", "--muted-foreground": "340 5% 39%",
  "--accent": "344 44% 95%", "--accent-foreground": "340 6% 10%", "--border": "352 13% 88%", "--input": "344 4% 53%", "--ring": "345 51% 46%", "--radius": "0.375rem",
} as CSSProperties;

function LogoOperatrice({ className, nom }: { className?: string; nom: string }) {
  return <svg viewBox={LOGO_VIEWBOX} className={className} fill="currentColor" role="img" aria-label={nom} dangerouslySetInnerHTML={{ __html: LOGO_SVG }} />;
}

/**
 * Logo de l'entreprise (module 13 T13.9) : opératrice sans logo déposé → logo officiel de Exemple (inchangé) ; sinon le
 * logo déposé (fond sombre : sa version sombre), sinon le nom.
 */
function Logo({ marque, nom, className, sombre }: { marque: Marque; nom: string; className?: string; sombre?: boolean }) {
  if (marque.logosIntegres) return <LogoOperatrice nom={nom} className={className} />;
  const url = (sombre && urlFichierMarque(marque, "logo-sombre")) || (!sombre && urlFichierMarque(marque, "logo")) || null;
  // eslint-disable-next-line @next/next/no-img-element -- logo servi par /api/marque (taille inconnue)
  if (url) return <img src={url} alt={nom} className={className} />;
  return <span className="text-lg font-semibold tracking-tight">{nom}</span>;
}

export const dynamic = "force-dynamic";

/**
 * Page publique : le client consulte sa soumission et la signe directement.
 * Accès par lien signé HMAC (texto/courriel) — aucune connexion requise.
 */
async function PublicSoumissionPageOrg({
  params,
  searchParams,
}: {
  params: { id: string; sig: string };
  searchParams?: { apercu?: string | string[] };
}) {
  if (!verifyQuoteToken(params.id, params.sig)) notFound();
  const identite = await getIdentite();
  const marque = identite.marque;
  // Opératrice : habillage du site de Exemple (THEME_OPERATRICE, Montserrat), inchangé ; autre organisation : son thème.
  const themeOrg = marque.operatrice ? null : await themeDeLOrganisation(marque.organisationId ?? undefined);
  const telephone = telephoneSoumission(identite);
  const telLien = lienTelephone(identite.telephoneSoumissions);

  // Page PUBLIQUE : seulement les champs affichés. Jamais aiDraft (coûts internes,
  // multiplicateur), estimationDetails, notes internes ni fiches de mesures.
  const quote = await (await prismaOrg()).db.quote.findUnique({
    where: { id: params.id },
    select: {
      numero: true,
      createdAt: true,
      dateValidite: true,
      brouillonAnnuleLe: true,
      signedAt: true,
      signedName: true,
      signedOptions: true,
      signaturePath: true,
      sousTotal: true,
      tps: true,
      tvq: true,
      total: true,
      typeSoumission: true,
      affichagePrixOptions: true,
      status: true, rabaisActif: true, rabaisType: true, rabaisValeur: true, rabaisDebutLe: true, rabaisFinLe: true, rabaisSigneHt: true,
      client: { select: { name: true, email: true } },
      lead: {
        select: {
          title: true,
          contacts: { select: { nom: true, email: true }, orderBy: { ordre: "asc" }, take: 1 },
        },
      },
      lignes: { select: { id: true, description: true, montant: true, role: true, groupe: true, requiert: true, parDefaut: true }, orderBy: { ordre: "asc" } },
    },
  });
  if (!quote) notFound();
  // Modalités de paiement : SEULEMENT les % de versements sont lus du brouillon (jamais le reste d'aiDraft vers la page).
  const aiDraft = (await (await prismaOrg()).db.quote.findUnique({ where: { id: params.id }, select: { aiDraft: true } }))?.aiDraft;
  const brouillon = aiDraft as { draft?: { acomptePct?: number; versements?: number[] | null; conception?: unknown; sansConception?: boolean } } | null;
  // G3 : « Votre conception » (configurateur 3D lié) — légendes, choix en mots et images servies à part ; jamais le reste
  const conceptionProjet = brouillon?.draft && !brouillon.draft.sansConception ? lireConception(brouillon.draft.conception) : null;
  const versements = versementsDe({ acomptePct: Number(brouillon?.draft?.acomptePct ?? 20), versements: brouillon?.draft?.versements ?? null });

  // Prix montré à côté de chaque option : choix de la soumission, sinon réglage de l'entreprise (défaut : les deux).
  const reglagePrix = (await (await prismaOrg()).db.organizationSettings.findFirst({ select: { affichagePrixOptions: true } }))?.affichagePrixOptions;
  const affichagePrix = affichagePrixEffectif(quote.affichagePrixOptions, reglagePrix);

  // Rabais de signature rapide : offert seulement sur une soumission envoyée, encore signable.
  const offre = quote.status === "ENVOYE" ? offreRabais(quote, new Date()) : null;
  const rabaisSigne = quote.rabaisSigneHt != null ? Number(quote.rabaisSigneHt) : 0;

  const destinataire =
    quote.client?.name ?? quote.lead?.contacts[0]?.nom ?? quote.lead?.title ?? "";
  const pdfUrl = `/api/public/soumission/${params.id}/${params.sig}`;
  const dejaSignee = !!quote.signedAt;
  let pdfVersionne = pdfUrl;
  // Pages du PDF montrées en images (le lecteur PDF du navigateur met des bandes sombres de chaque côté) ;
  // échec (poppler absent, PDF illisible) → 0 → repli sur l'iframe.
  let nbPages = 0;
  // Version du PDF dans l'adresse (empreinte du fichier) : après « Régénérer », le navigateur ne montre jamais
  // l'ancien PDF ni les anciennes images gardées en cache (max-age 1 h).
  let version = "";
  try {
    const pdf = await getQuotePdfBuffer(params.id);
    if (pdf) {
      version = createHash("sha256").update(pdf.buffer).digest("hex").slice(0, 12);
      nbPages = Math.min(await nombrePagesPdf(pdf.buffer), 50);
    }
  } catch {
    nbPages = 0;
  }
  if (version) pdfVersionne = `${pdfUrl}?v=${version}`;

  // Devis « à options » : le client choisit ses options avant de signer.
  // Règles partagées avec la route de signature (lib/soumission-choix.ts), lues sur les
  // LIGNES seulement : forfait → choix exclusifs ; options seules → cases libres (inchangé).
  const lignesNum = quote.lignes.map((l) => ({ id: l.id, description: l.description, montant: Number(l.montant) }));
  const mode = modeSignature(lignesNum);
  // Plan 24 : options choisies selon leur rôle (BASE / CHOIX / AJOUT) ; forfait = choix exclusifs d'avant.
  const ctxOptions = contexteOptions(quote.lignes, aiDraft);
  const parRoles = avecChoixParRoles(ctxOptions);
  const choixForfait = ctxOptions.regles.source === "forfait" ? ctxOptions.regles.choixForfait ?? null : null;
  const selectionDepart = parRoles ? selectionInitiale(ctxOptions) : [];
  const optionMode = parRoles || !!choixForfait;
  const optionsChoisies = (quote.signedOptions as { id?: string; description: string; montant: number }[] | null) ?? null;
  // Choix exclusif signé : on affiche le choix (« Forfait · … ») plutôt que ses lignes.
  const choixSigne =
    mode.mode === "exclusif" && optionsChoisies
      ? mode.choix.find((c) => c.ids.length === optionsChoisies.length && optionsChoisies.every((o) => o.id && c.ids.includes(o.id))) ?? null
      : null;

  // Lot 1 (L1-04) : même règle que la route de signature (lib/soumissions/signable.ts). Pas signable (brouillon, refusée,
  // expirée, contrat pas prêt) → bandeau à la place du formulaire. Contrat illisible → « rechargez », JAMAIS un
  // formulaire sans contrat. Contrat (plan 22) : null = organisation sans contrat ou soumission d'avant le plan 22.
  let etatSignature: EtatSignable | null = null;
  let contrat: EtatContrat | null = null;
  let contratEnErreur = false;
  if (!dejaSignee) {
    try {
      const v = await chargerEtatSignable({ id: params.id, status: quote.status, signedAt: quote.signedAt, brouillonAnnuleLe: quote.brouillonAnnuleLe, dateValidite: quote.dateValidite, createdAt: quote.createdAt });
      etatSignature = v.etat;
      contrat = v.contrat;
    } catch (e) {
      journal.error(`[signature] page publique ${quote.numero} : contrat illisible`, e);
      contratEnErreur = true;
    }
  }
  const signable = !dejaSignee && !contratEnErreur && etatSignature?.ok === true;
  const messageBandeau = dejaSignee || signable
    ? null
    : contratEnErreur || !etatSignature || etatSignature.ok
      ? "Un problème temporaire empêche d'afficher le formulaire de signature. Rechargez la page dans un instant."
      : messageNonSignable(etatSignature.raison);
  // Plan 24 : contrat affiché au départ = rempli avec la configuration pré-cochée (il suit ensuite les choix du client).
  let contratDepart = contrat ? contratHtml(contrat.blocs) : null;
  if (contratDepart && parRoles) {
    const m = montantsSelection(ctxOptions, selectionDepart);
    if (m.ok) {
      const e = await chargerContrat(params.id, { totaux: { sousTotal: m.ht, tps: m.tps, tvq: m.tvq, total: m.ttc } }).catch(() => null);
      if (e) contratDepart = contratHtml(e.blocs);
    }
  }
  // L2A-30 : après la signature, seulement ce que le client a retenu (pas toutes les options offertes) ; la copie par
  // courriel n'est promise que si elle a pu partir (adresse connue, signature en ligne : « Signée sur papier » n'envoie
  // la confirmation que sur demande).
  const lignesAffichees: { id: string; description: string; montant: unknown }[] = dejaSignee && optionsChoisies && optionsChoisies.length > 0
    ? optionsChoisies.map((o, i) => ({ id: o.id ?? `retenue-${i}`, description: o.description, montant: o.montant }))
    : quote.lignes;
  const copieParCourriel = !!(quote.client?.email ?? quote.lead?.contacts[0]?.email) && !!quote.signaturePath;
  // Conception 3D de référence (I1) : version du configurateur figée à la signature (lien à part, le contrat ne change pas).
  const conception = dejaSignee ? await (await prismaOrg()).db.configurateurSignature.findUnique({ where: { quoteId: params.id }, select: { version: true } }).catch(() => null) : null;

  return (
    <main className={`${marque.operatrice ? `${montserrat.className} ` : ""}flex min-h-screen flex-col bg-background text-foreground`} style={marque.operatrice ? THEME_OPERATRICE : undefined} data-page-signature>
      <StyleMarque theme={themeOrg} />
      {/* L4-13 : « Ouvrir comme le client (non compté) » ajoute ?apercu=equipe : aucune ouverture envoyée au compteur. */}
      {searchParams?.apercu !== "equipe" && <CompteurVue url={`${pdfUrl}/vue`} />}
      {/* En-tête : le logo et le téléphone, comme sur le site public */}
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-4">
          <a href={identite.siteUrl ?? undefined} target="_blank" rel="noreferrer" aria-label={`${identite.nom}, site Web`}><Logo marque={marque} nom={identite.nom} className="h-7 w-auto sm:h-8" /></a>
          <a href={telLien} className="text-sm font-medium text-primary hover:underline">{telephone}</a>
        </div>
      </header>

      {/* Bandeau du titre : lavis rose, surtitre en capitales interlettrées */}
      <div className="border-b" style={{ backgroundColor: lavis(marque) }}>
        <div className="mx-auto max-w-3xl px-4 py-8 sm:py-10">
          <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-primary">{GABARITS[typeEffectif(quote.typeSoumission)].sousTitrePublic}</p>
          <h1 className="mt-2 text-3xl font-light tracking-tight sm:text-4xl">Votre soumission</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            <strong className="font-semibold text-foreground">{quote.numero}</strong> · préparée pour <strong className="font-semibold text-foreground">{destinataire}</strong> · {formatDate(quote.createdAt)}
            {quote.dateValidite ? ` · valide jusqu'au ${formatDate(quote.dateValidite)}` : ""}
          </p>
        </div>
      </div>

      <div className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8">
        {dejaSignee && (
          <div className="flex items-start gap-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-4">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            <div>
              <p className="text-lg font-semibold">Merci {quote.signedName?.split(/\s+/)[0] ?? ""} ! Votre soumission est signée.</p>
              <p className="text-sm text-muted-foreground">
                Signée par {quote.signedName} le {formatDate(quote.signedAt!)}.{copieParCourriel ? " Une copie signée vous a aussi été envoyée par courriel." : ""}
              </p>
              <a
                href={`${pdfUrl}/copie-signee`}
                className="mt-3 inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
                data-copie-signee
              >
                <Download className="h-4 w-4" /> Télécharger ma copie signée
              </a>
              {conception && (
                <a href={cheminConceptionSignee(params.id)} target="_blank" rel="noreferrer" className="ml-2 mt-3 inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm font-medium text-primary hover:bg-muted" data-conception-signee>
                  {libelleConceptionSignee(conception.version)}
                </a>
              )}
              {rabaisSigne > 0 && (
                <p className="mt-3 text-sm font-medium text-primary" data-rabais-accorde>Rabais de signature rapide accordé : −{formatCAD(rabaisSigne)} avant taxes, déjà déduit de votre total de {formatCAD(Number(quote.total))}.</p>
              )}
              <div className="mt-4 text-sm" data-prochaines-etapes>
                <p className="font-medium">Vos prochaines étapes</p>
                <ol className="mt-1 list-decimal space-y-1 pl-5 text-muted-foreground">
                  <li>Nous vous contactons très bientôt pour confirmer les détails et réserver votre date de début.</li>
                  <li>Paiement : {phraseVersements(versements, Number(quote.total), formatCAD)}.</li>
                  <li>Nous réalisons les travaux tels que décrits dans la soumission.</li>
                </ol>
                <p className="mt-2">Des questions ? Appelez-nous au <a href={telLien} className="font-medium text-primary hover:underline">{telephone}</a>.</p>
              </div>
              {choixSigne ? (
                <p className="mt-2 text-sm">☑ {choixSigne.libelle} — <strong>{formatCAD(choixSigne.montants.ttc)}</strong> taxes incluses</p>
              ) : optionsChoisies && optionsChoisies.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-sm">
                  {optionsChoisies.map((o, i) => (
                    <li key={i}>☑ {o.description} — <strong>{formatCAD(o.montant)}</strong> + tx</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}

        {messageBandeau && (
          <div className="rounded-lg border border-primary/30 bg-card p-4 text-center" role="status" data-non-signable={etatSignature && !etatSignature.ok ? etatSignature.raison : "ERREUR"}>
            <p className="font-medium">{messageBandeau}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Des questions ? Appelez-nous au <a href={telLien} className="font-medium text-primary hover:underline">{telephone}</a>.
            </p>
          </div>
        )}

        {/* Résumé des montants (en mode options, le choix interactif est dans le bloc signature) */}
        {Number(quote.total) > 0 && !(optionMode && !dejaSignee) && (
          <div className="rounded-lg border bg-card p-4">
            {lignesAffichees.length > 0 && (
              <ul className="mb-3 divide-y text-sm">
                {lignesAffichees.map((l) => (
                  <li key={l.id} className="flex items-start justify-between gap-4 py-2">
                    <span>{l.description}</span>
                    <span className="shrink-0 tabular-nums">{formatCAD(Number(l.montant))}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="ml-auto max-w-xs space-y-1 text-sm">
              {rabaisSigne > 0 && (
                <div className="flex justify-between text-primary">
                  <span>Rabais de signature rapide</span>
                  <span className="tabular-nums">−{formatCAD(rabaisSigne)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground">Sous-total</span>
                <span className="tabular-nums">{formatCAD(Number(quote.sousTotal))}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">TPS</span>
                <span className="tabular-nums">{formatCAD(Number(quote.tps))}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">TVQ</span>
                <span className="tabular-nums">{formatCAD(Number(quote.tvq))}</span>
              </div>
              <div className="flex justify-between border-t pt-1 text-base font-bold">
                <span>Total</span>
                <span className="tabular-nums">{formatCAD(Number(quote.total))}</span>
              </div>
            </div>
          </div>
        )}

        {conceptionProjet && <ConceptionSignature conception={conceptionProjet} base={`/api/public/soumission/${params.id}/${params.sig}/conception`} entreprise={identite.nom} />}

        {/* PDF intégré, avec « Télécharger » et « Imprimer » bien en vue au-dessus */}
        <div className="overflow-hidden rounded-lg border bg-card">
          <div className="border-b p-3">
            <ActionsPdf pdfUrl={pdfVersionne} telechargerUrl={`${pdfUrl}?telecharger=1${version ? `&v=${version}` : ""}`} numero={quote.numero} />
          </div>
          {nbPages > 0 ? (
            <div className="h-[70vh] divide-y overflow-y-auto bg-white sm:h-[80vh]">
              {Array.from({ length: nbPages }, (_, i) => (
                // eslint-disable-next-line @next/next/no-img-element -- page du PDF rendue par le serveur
                <img
                  key={i}
                  src={`${pdfUrl}/apercu/${i + 1}${version ? `?v=${version}` : ""}`}
                  alt={`Soumission ${quote.numero}, page ${i + 1} sur ${nbPages}`}
                  loading={i === 0 ? "eager" : "lazy"}
                  className="block h-auto w-full"
                />
              ))}
            </div>
          ) : (
            <iframe
              src={pdfVersionne}
              title={`Soumission ${quote.numero}`}
              className="h-[60vh] w-full sm:h-[70vh]"
            />
          )}
          <div className="border-t p-3 text-center">
            <a
              href={pdfVersionne}
              target="_blank"
              rel="noreferrer"
              className="text-sm font-medium text-primary hover:underline"
            >
              Ouvrir le PDF dans un nouvel onglet
            </a>
          </div>
        </div>

        {/* Signature (avec choix des options si applicable) : seulement si la route l'accepterait */}
        {signable && (
          <SignForm
            contrat={contratDepart}
            quoteId={params.id}
            sig={params.sig}
            defaultName={destinataire}
            total={Number(quote.total)}
            options={null}
            choixExclusifs={choixForfait}
            regles={parRoles ? reglesPubliques(ctxOptions) : null}
            selectionInitiale={selectionDepart}
            rabaisEnsemble={parRoles ? ctxOptions.rabais : null}
            entreprise={identite.nom}
            versements={versements}
            affichagePrix={affichagePrix}
            sousTotal={Number(quote.sousTotal)}
            offreRabais={offre}
          />
        )}

        <p className="text-center text-sm text-muted-foreground">
          Des questions? Répondez au texto reçu ou appelez-nous au <a href={telLien} className="font-medium text-primary hover:underline">{telephone}</a>.
        </p>
      </div>

      {/* Pied de page sombre, logo blanc : comme le site */}
      <footer style={{ backgroundColor: "#141112", color: "#e7e0e2" }}>
        <div className="mx-auto flex max-w-3xl flex-col items-center gap-3 px-4 py-8 text-center">
          <Logo marque={marque} nom={identite.nom} className="h-6 w-auto text-white" sombre />
          {marque.operatrice && <p className="text-[10px] uppercase tracking-[0.2em]" style={{ color: paletteInfolettre(marque).bright }}>Construction · Rénovation · Terrassement</p>}
          <p className="text-xs">
            <a href={telLien} className="hover:underline">{telephone}</a> · <a href={identite.siteUrl ?? undefined} target="_blank" rel="noreferrer" className="hover:underline">{identite.site}</a> · {identite.rbq}
          </p>
          <p className="text-[11px] opacity-70">{identite.raisonSociale}</p>
        </div>
      </footer>
    </main>
  );
}

export default async function PublicSoumissionPage(a0: Parameters<typeof PublicSoumissionPageOrg>[0]) {
  return dansOrgDeLigne("Quote", "id", a0.params.id, () => PublicSoumissionPageOrg(a0), pageIndisponible);
}
