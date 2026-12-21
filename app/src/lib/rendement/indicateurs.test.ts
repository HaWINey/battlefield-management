import { describe, expect, it } from "vitest";
import { calculerCoutParEtape } from "@/lib/marketing/cout-par-lead";
import {
  afficherCout,
  afficherTaux,
  carnetCommandes,
  carnetSemaines,
  cohorteParSource,
  comptesClientsEnRetard,
  coutParEtapeCohorte,
  delaisPremierContact,
  margePrevue,
  motifsPerte,
  rdvManques,
  resumeOptions,
  soumissionsEnvoyees,
  soumissionsQuiDorment,
  tauxConclusion90j,
  tempsParEtape,
  ventesSignees,
  type LeadRendement,
  type QuoteRendement,
} from "./indicateurs";
import { periodeGlissante } from "./periode";

const D = (s: string) => new Date(s);
const META = "Facebook / Instagram (pub)" as const;
const q = (o: Partial<QuoteRendement> = {}): QuoteRendement => ({ sousTotal: 0, premierEnvoiLe: null, brouillonAnnuleLe: null, signedAt: null, coutPrevu: null, ...o });
const lead = (o: Partial<LeadRendement> = {}): LeadRendement => ({ source: META, stage: "NOUVEAU", rdvAt: null, evenements: [], aEuRdvBooke: false, rdvNonAnnule: false, quotes: [], ...o });

describe("affichage commun (L7-01)", () => {
  it("taux sur moins de 5 éléments : « 2 / 3 »", () => {
    expect(afficherTaux(2, 3)).toBe("2 / 3");
    expect(afficherTaux(1, 8)).toBe("12,5 %");
    expect(afficherTaux(0, 0)).toBe("—");
  });
  it("coût sans dépense connue : jamais 0 $", () => {
    expect(afficherCout(null)).toBe("— (dépense inconnue)");
  });
});

describe("cohorte par source (L7-01)", () => {
  const signee = q({ sousTotal: 10000, premierEnvoiLe: D("2026-12-02T15:00:00Z"), signedAt: D("2026-12-05T15:00:00Z"), coutPrevu: 7000 });
  const leads = [
    lead({ aEuRdvBooke: true }),
    lead({ stage: "SOUMISSION", quotes: [signee] }),
    lead(),
    lead({ source: "Référence" }),
    lead({ source: "Client répété", stage: "GAGNE", quotes: [q({ sousTotal: 5000, signedAt: D("2026-12-06T15:00:00Z") })] }),
  ];
  const depenses = [{ source: META, montant: 300 }];
  const r = cohorteParSource(leads, depenses);
  const ligne = (s: string) => r.lignes.find((l) => l.source === s)!;

  it("une ligne par source, de la dépense au contrat", () => {
    expect(ligne(META)).toMatchObject({ depense: 300, leads: 3, coutParLead: 100, rdv: 2, coutParRdv: 150, soumissions: 1, contrats: 1, tauxConclusion: 100, coutParContrat: 300, valeurSignee: 10000, rendement: 33.3, margePrevuePct: 30, projetsBudgetes: 1, projetsSignes: 1 });
    expect(r.lignes.map((l) => l.source)).toEqual([META, "Client répété", "Référence"]);
  });

  it("source sans dépense : coût « inconnu », jamais 0", () => {
    expect(ligne("Référence")).toMatchObject({ depense: null, coutParLead: null, coutParRdv: null });
    expect(ligne("Client répété")).toMatchObject({ depense: null, contrats: 1, valeurSignee: 5000, rendement: null });
  });

  it("total : tous les leads valides ; coût par lead = calcul unique (sources payantes)", () => {
    expect(r.total).toMatchObject({ leads: 5, depense: 300, coutParLead: 100, rdv: 3, coutParRdv: 100, contrats: 2, coutParContrat: 150, valeurSignee: 15000, rendement: 50 });
  });

  it("non-régression : même coût par lead que /pubs pour des leads Lead Ads", () => {
    const pubs = calculerCoutParEtape(depenses, leads.filter((l) => l.source === META).map((l) => ({ source: META, stage: String(l.stage), rdvAt: l.rdvAt, evenements: l.evenements })), META);
    expect(ligne(META).coutParLead).toBe(pubs.coutParLead);
  });

  it("sans dépense du tout : coût null", () => {
    expect(cohorteParSource([lead()], []).lignes[0].coutParLead).toBeNull();
  });

  it("brouillon annulé : pas une soumission envoyée", () => {
    const x = cohorteParSource([lead({ quotes: [q({ premierEnvoiLe: D("2026-12-02T15:00:00Z"), brouillonAnnuleLe: D("2026-12-03T15:00:00Z") })] })], []);
    expect(x.total.soumissions).toBe(0);
  });

  it("marge prévue : seulement les projets budgétés", () => {
    expect(margePrevue([{ sousTotal: 10000, coutPrevu: 8000 }, { sousTotal: 5000, coutPrevu: null }])).toEqual({ pct: 20, budgetes: 1, total: 2 });
  });
});

describe("coutParEtape aligné sur la cohorte de Rendement (passe 15)", () => {
  const signee = q({ sousTotal: 10000, premierEnvoiLe: D("2026-12-02T15:00:00Z"), signedAt: D("2026-12-05T15:00:00Z") });
  const leads = [
    lead({ aEuRdvBooke: true }),
    lead({ stage: "SOUMISSION", quotes: [signee] }),
    lead({ rdvNonAnnule: true }),
    lead({ source: "Google Ads" }),
    lead({ source: "Référence", aEuRdvBooke: true }),
    lead({ source: "Client répété", quotes: [q({ sousTotal: 5000, signedAt: D("2026-12-06T15:00:00Z") })] }),
  ];
  const depenses = [{ source: META, montant: 300 }, { source: "Google Ads" as const, montant: 100 }, { source: "Client répété" as const, montant: 50 }];
  const r = cohorteParSource(leads, depenses);

  it("une source : mêmes chiffres que sa ligne de l'onglet Sources", () => {
    const c = coutParEtapeCohorte(leads, depenses, META);
    const l = r.lignes.find((x) => x.source === META)!;
    expect(c).toMatchObject({ source: META, depense: l.depense, leads: l.leads, rdv: l.rdv, contrats: l.contrats, coutParLead: l.coutParLead, coutParRdv: l.coutParRdv, coutParContrat: l.coutParContrat });
    expect(c).toMatchObject({ leads: 3, rdv: 3, contrats: 1, coutParLead: 100, coutParRdv: 100, coutParContrat: 300 });
  });

  it("sans source : sources payantes seulement ; coût par lead = ligne Total de Rendement", () => {
    const c = coutParEtapeCohorte(leads, depenses, null);
    expect(c).toMatchObject({ source: null, depense: 400, leads: 4, rdv: 3, contrats: 1, coutParRdv: 133.33, coutParContrat: 400 });
    expect(c.coutParLead).toBe(r.total.coutParLead);
  });

  it("sans dépense connue : coûts null, jamais 0 $", () => {
    expect(coutParEtapeCohorte([lead({ source: "Référence" })], [], "Référence")).toMatchObject({ depense: 0, leads: 1, coutParLead: null, coutParRdv: null, coutParContrat: null });
  });
});

describe("activité (L7-01)", () => {
  const p = periodeGlissante(7, D("2026-12-16T15:00:00Z")); // 10 → 16 déc.

  it("délai du premier appel : minutes ouvrables, porte-à-porte exclu, jamais appelés à part", () => {
    const maintenant = D("2026-12-16T15:00:00Z");
    const r = delaisPremierContact(
      [
        { source: META, createdAt: D("2026-12-10T15:00:00Z"), premierAppelLe: D("2026-12-10T15:04:00Z"), premierContactLe: D("2026-12-10T15:00:30Z") },
        { source: META, createdAt: D("2026-12-11T00:58:00Z"), premierAppelLe: D("2026-12-11T13:03:00Z"), premierContactLe: null },
        { source: META, createdAt: D("2026-12-12T15:00:00Z"), premierAppelLe: D("2026-12-12T15:30:00Z"), premierContactLe: null },
        { source: "Porte-à-porte", createdAt: D("2026-12-12T15:00:00Z"), premierAppelLe: null, premierContactLe: null },
        { source: META, createdAt: D("2026-12-13T15:00:00Z"), premierAppelLe: null, premierContactLe: null },
        { source: META, createdAt: D("2026-12-16T14:00:00Z"), premierAppelLe: null, premierContactLe: null },
      ],
      maintenant,
    );
    expect(r).toMatchObject({ medianeAppelMin: 5, appeles: 3, appelesDansLeDelai: 2, base: 5, pctAppelesDansLeDelai: 40, jamaisAppeles: 1, medianeContactMin: 0.5 });
  });

  it("RDV manqués : absents ÷ rendez-vous non annulés de la période", () => {
    const r = rdvManques(
      [
        { dateHeure: D("2026-12-12T15:00:00Z"), statut: "NO_SHOW" },
        { dateHeure: D("2026-12-13T15:00:00Z"), statut: "ANNULE" },
        { dateHeure: D("2026-12-14T15:00:00Z"), statut: "COMPLETE" },
        { dateHeure: D("2026-11-14T15:00:00Z"), statut: "NO_SHOW" },
      ],
      p,
    );
    expect(r).toEqual({ manques: 1, base: 2, pct: 50 });
  });

  it("soumissions envoyées : nombre, $, fourchette, % à 2 options", () => {
    const r = soumissionsEnvoyees(
      [
        { premierEnvoiLe: D("2026-12-12T15:00:00Z"), brouillonAnnuleLe: null, sousTotal: 10000, min: 8000, max: 14000, deuxChoixOuPlus: true },
        { premierEnvoiLe: D("2026-12-13T15:00:00Z"), brouillonAnnuleLe: null, sousTotal: 5000, deuxChoixOuPlus: false },
        { premierEnvoiLe: D("2026-11-13T15:00:00Z"), brouillonAnnuleLe: null, sousTotal: 9999, deuxChoixOuPlus: false },
      ],
      p,
    );
    expect(r).toEqual({ nombre: 2, total: 15000, min: 13000, max: 19000, deuxOptionsOuPlus: 1, pctDeuxOptionsOuPlus: 50 });
  });

  it("une seule ligne : un seul choix", () => {
    const o = resumeOptions([{ id: "a", description: "Travaux de cuisine", montant: 1000 }]);
    expect(o.deuxChoixOuPlus).toBe(false);
    expect(o.min).toBe(o.max);
  });

  it("ventes signées : soumissions + avenants de la période, ticket moyen", () => {
    const r = ventesSignees(
      [{ signedAt: D("2026-12-12T15:00:00Z"), sousTotal: 10000 }, { signedAt: D("2026-12-14T15:00:00Z"), sousTotal: 20000 }, { signedAt: D("2026-11-01T15:00:00Z"), sousTotal: 1 }],
      [{ signeLe: D("2026-12-15T15:00:00Z"), montant: 500 }],
      p,
    );
    expect(r).toEqual({ total: 30500, soumissions: 30000, avenants: 500, nombre: 2, ticketMoyen: 15000 });
  });

  it("taux de conclusion 90 j : signées ÷ décidées, brouillons annulés exclus", () => {
    const r = tauxConclusion90j(
      [
        { status: "ACCEPTE", signedAt: D("2026-11-01T15:00:00Z"), decideLe: null, brouillonAnnuleLe: null },
        { status: "REFUSE", signedAt: null, decideLe: D("2026-12-01T15:00:00Z"), brouillonAnnuleLe: null },
        { status: "EXPIRE", signedAt: null, decideLe: D("2026-12-01T15:00:00Z"), brouillonAnnuleLe: D("2026-12-01T15:00:00Z") },
        { status: "REFUSE", signedAt: null, decideLe: D("2026-06-01T15:00:00Z"), brouillonAnnuleLe: null },
      ],
      p,
    );
    expect(r).toEqual({ signees: 1, decidees: 2, pct: 50 });
  });

  it("soumissions qui dorment : 14 j et plus sans décision (pas celles que le client ouvre encore)", () => {
    const m = D("2026-12-16T15:00:00Z");
    const r = soumissionsQuiDorment(
      [
        { status: "ENVOYE", signedAt: null, envoyeeLe: D("2026-11-26T15:00:00Z"), vues: 0, derniereVue: null, sousTotal: 8000 },
        { status: "ENVOYE", signedAt: null, envoyeeLe: D("2026-11-26T15:00:00Z"), vues: 3, derniereVue: D("2026-12-14T15:00:00Z"), sousTotal: 9000 },
        { status: "ENVOYE", signedAt: null, envoyeeLe: D("2026-12-10T15:00:00Z"), vues: 0, derniereVue: null, sousTotal: 7000 },
      ],
      m,
    );
    expect(r).toEqual({ nombre: 1, total: 8000 });
  });

  it("carnet de commandes et en semaines", () => {
    const c = carnetCommandes([
      { termine: false, sousTotalSigne: 30000, avenantsAcceptes: 2000, facturesHt: 12000 },
      { termine: true, sousTotalSigne: 50000, avenantsAcceptes: 0, facturesHt: 10000 },
    ]);
    expect(c).toBe(20000);
    expect(carnetSemaines(c, 40000)).toBe(4);
    expect(carnetSemaines(c, 0)).toBeNull();
  });

  it("comptes clients en retard de plus de 30 j (calcul de list_receivables)", () => {
    const r = comptesClientsEnRetard(
      [
        { statut: "ENVOYEE", total: 1000, paye: 200, date: D("2026-10-20T12:00:00Z"), dateEcheance: D("2026-11-01T12:00:00Z") },
        { statut: "EN_RETARD", total: 500, paye: 0, date: D("2026-11-20T12:00:00Z"), dateEcheance: null },
        { statut: "PAYEE", total: 900, paye: 900, date: D("2026-09-01T12:00:00Z"), dateEcheance: null },
        { statut: "ENVOYEE", total: 300, paye: 300, date: D("2026-09-01T12:00:00Z"), dateEcheance: null },
      ],
      "2026-12-16",
    );
    expect(r).toEqual({ nombre: 1, total: 800 });
  });

  it("motifs de perte de la période", () => {
    const r = motifsPerte(
      [
        { perduRaison: "Trop cher", perduLe: D("2026-12-12T15:00:00Z") },
        { perduRaison: "Trop cher", perduLe: D("2026-12-13T15:00:00Z") },
        { perduRaison: null, perduLe: D("2026-12-14T15:00:00Z") },
        { perduRaison: "Trop cher", perduLe: D("2026-10-14T15:00:00Z") },
      ],
      p,
    );
    expect(r).toEqual([
      { raison: "Trop cher", nombre: 2, pct: 66.7 },
      { raison: "Non précisée", nombre: 1, pct: 33.3 },
    ]);
  });

  it("temps par étape : séjours terminés dans la période, début d'historique ignoré", () => {
    const cree = D("2026-12-10T15:00:00Z");
    const r = tempsParEtape(
      [
        {
          createdAt: cree,
          passages: [
            { de: null, a: "NOUVEAU", le: cree },
            { de: "NOUVEAU", a: "RDV_BOOKE", le: D("2026-12-11T15:00:00Z") },
            { de: "RDV_BOOKE", a: "SOUMISSION_A_FAIRE", le: D("2026-12-14T15:00:00Z") },
          ],
        },
        { createdAt: D("2026-10-01T15:00:00Z"), passages: [{ de: null, a: "SOUMISSION", le: D("2026-12-02T05:00:00Z") }, { de: "SOUMISSION", a: "GAGNE", le: D("2026-12-12T15:00:00Z") }] },
      ],
      p,
    );
    expect(r).toEqual([
      { etape: "NOUVEAU", medianeJours: 1, moyenneJours: 1, sejours: 1 },
      { etape: "RDV_BOOKE", medianeJours: 3, moyenneJours: 3, sejours: 1 },
    ]);
  });
});
