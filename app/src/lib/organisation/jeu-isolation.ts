import { Prisma, type PrismaClient } from "@prisma/client";
import { ORG_SCOPED_MODELS } from "./modeles";
import { prismaPourOrg } from "./contexte";

/**
 * Étape 7 T7.11 — jeu de données SYNTHÉTIQUE d'isolation, GÉNÉRÉ depuis le DMMF Prisma : pour chaque
 * modèle de ORG_SCOPED_MODELS, une ligne minimale valide dans l'organisation A et une dans B (clés
 * étrangères requises fabriquées dans la MÊME organisation, récursivement). Les champs texte requis de A
 * portent un MARQUEUR (« MARQUEUR-OPERATRICE-<modèle>-<champ>-<n> ») : toute réponse vue par B qui le contient
 * est une fuite. Utilisé par isolation-modeles.int.test.ts (base jetable) et par scripts/isolation-jeu.ts
 * (test de bout en bout, scripts/tests-isolation.sh). JAMAIS sur la prod (DATABASE_URL vérifiée par
 * les appelants).
 *
 * Un nouveau modèle scopé est fabriqué sans rien écrire ; s'il ne peut pas l'être simplement, il va dans
 * NON_FABRIQUES avec sa raison (le test échoue s'il n'est ni fabriqué ni listé).
 */

export const MARQUEUR_A = "MARQUEUR-OPERATRICE";
export const MARQUEUR_B = "ORG-B";

/** Modèles scopés qu'on ne fabrique pas, avec la raison. Vide : tous sont fabriqués. */
export const NON_FABRIQUES: Record<string, string> = {};

type Champ = Prisma.DMMF.Field;
type Modele = Prisma.DMMF.Model;
type Ligne = Record<string, unknown>;

const DMMF = Prisma.dmmf.datamodel;
const MODELES = new Map(DMMF.models.map((m) => [m.name, m]));
const ENUMS = new Map(DMMF.enums.map((e) => [e.name, e.values.map((v) => v.name)]));
const SCOPES = new Set<string>(ORG_SCOPED_MODELS);
export const delegueDe = (m: string) => m.charAt(0).toLowerCase() + m.slice(1);
export const tableDe = (m: string) => MODELES.get(m)?.dbName ?? m;

/** Date fixe dans le futur pour ce qui serait traité à échéance (jobs, rappels) : rien ne s'exécute. */
const LOIN = new Date("2099-01-01T12:00:00Z");

/**
 * Valeurs imposées (le reste est généré). Seulement ce qui doit avoir un sens pour l'app : un job ou un
 * rappel ne doit jamais devenir dû, un horaire doit rester lisible.
 */
const SURCHARGES: Record<string, (n: number) => Ligne> = {
  ScheduledJob: () => ({ status: "CANCELLED", runAt: LOIN, payload: { t711: true } }),
  Reminder: () => ({ rappelAt: LOIN }),
  AvailabilityRule: () => ({ jourSemaine: 1, heureDebut: "08:00", heureFin: "09:00" }),
  RecurringExpense: () => ({ prochaineDate: LOIN }),
  PushAbonnement: (n) => ({ endpoint: `https://push.invalid/t711-${n}-${Math.random().toString(36).slice(2)}` }),
  // Contrainte LiaisonPub_numero_actif_chk : liaison vivante ⇒ numeroActif = numero.
  LiaisonPub: (n) => {
    const numero = `9${n}${Date.now()}`.slice(0, 18);
    return { type: "META_PIXEL", etat: "DEMANDEE", numero, numeroActif: numero };
  },
};

export interface LigneFabriquee {
  modele: string;
  org: string;
  /** Ligne créée (ou existante réutilisée, voir `existante`). */
  ligne: Ligne;
  /** Filtre unique Prisma (findUnique / update / delete) : { id } ou { a_b: { a, b } }. */
  unique: Ligne;
  /** Filtre « à plat » des champs de la clé primaire (findMany / count / updateMany / deleteMany). */
  cle: Ligne;
  /** Ligne déjà là (ex. OrganizationSettings, unique par organisation) : marquée puis restaurée. */
  existante?: Ligne;
}

export interface Jeu {
  A: Map<string, LigneFabriquee>;
  B: Map<string, LigneFabriquee>;
  echecs: { modele: string; org: string; erreur: string }[];
  /** Lignes dans l'ordre de création (parents d'abord) : nettoyage en ordre inverse. */
  ordre: LigneFabriquee[];
}

const champsCle = (m: Modele): string[] => (m.primaryKey?.fields?.length ? [...m.primaryKey.fields] : m.fields.filter((f) => f.isId).map((f) => f.name));

export function filtresCle(modele: string, ligne: Ligne): { unique: Ligne; cle: Ligne } {
  const m = MODELES.get(modele)!;
  const champs = champsCle(m);
  const cle = Object.fromEntries(champs.map((c) => [c, ligne[c]]));
  return { cle, unique: champs.length === 1 ? cle : { [champs.join("_")]: cle } };
}

/** Champs texte requis « libres » (pas de clé, pas d'unique, pas de FK) : ceux qui portent le marqueur. */
export function champsTexteLibres(modele: string): string[] {
  const m = MODELES.get(modele)!;
  const fk = new Set(m.fields.flatMap((f) => f.relationFromFields ?? []));
  const cle = new Set(champsCle(m));
  return m.fields
    .filter((f) => f.kind === "scalar" && f.type === "String" && !f.isList && f.isRequired && !f.isId && !f.isUnique && !fk.has(f.name) && !cle.has(f.name) && f.name !== "organizationId")
    .map((f) => f.name);
}

/**
 * Fabrique le jeu dans A et B. `utilisateurs` : un utilisateur par organisation (FK vers User).
 * Les modèles en échec sont rendus dans `echecs` (le test les exige vides ou listés).
 */
export async function fabriquerJeu(db: PrismaClient, orgs: { A: string; B: string }, utilisateurs: Record<string, string>): Promise<Jeu> {
  let n = 0;
  const memo = new Map<string, Promise<LigneFabriquee>>();
  const jeu: Jeu = { A: new Map(), B: new Map(), echecs: [], ordre: [] };

  const valeur = (modele: string, f: Champ, org: string): unknown => {
    n += 1;
    const pref = org === orgs.A ? MARQUEUR_A : MARQUEUR_B;
    if (f.kind === "enum") return ENUMS.get(f.type)![0];
    switch (f.type) {
      case "String":
        return f.isId ? `t711${org === orgs.A ? "a" : "b"}${n}${Math.random().toString(36).slice(2, 10)}` : `${pref}-${modele}-${f.name}-${n}`;
      case "Int":
        return n;
      case "BigInt":
        return BigInt(n);
      case "Float":
        return 1;
      case "Decimal":
        return "1";
      case "Boolean":
        return false;
      case "DateTime":
        return new Date();
      case "Json":
        return { t711: `${pref}-${modele}-${f.name}-${n}` };
      case "Bytes":
        return Buffer.from("t711");
      default:
        throw new Error(`type non géré ${f.type} (${modele}.${f.name})`);
    }
  };

  const fabriquer = (modele: string, org: string): Promise<LigneFabriquee> => {
    const k = `${org}:${modele}`;
    let p = memo.get(k);
    if (!p) {
      p = creer(modele, org);
      memo.set(k, p);
    }
    return p;
  };

  async function creer(modele: string, org: string): Promise<LigneFabriquee> {
    const m = MODELES.get(modele);
    if (!m) throw new Error(`modèle inconnu ${modele}`);
    const data: Ligne = { organizationId: org };
    const fk = new Map<string, Champ>(); // champ scalaire de FK → relation
    for (const r of m.fields.filter((f) => f.kind === "object" && f.relationFromFields?.length)) for (const c of r.relationFromFields!) fk.set(c, r);

    for (const f of m.fields) {
      if (f.kind === "object" || f.name === "organizationId" || f.isList || f.isUpdatedAt) continue;
      const rel = fk.get(f.name);
      if (rel) {
        if (!rel.isRequired) continue;
        const i = rel.relationFromFields!.indexOf(f.name);
        const vers = rel.relationToFields?.[i] ?? "id";
        if (rel.type === "Organization") data[f.name] = org;
        else if (rel.type === "User") data[f.name] = utilisateurs[org];
        else if (SCOPES.has(rel.type)) data[f.name] = (await fabriquer(rel.type, org)).ligne[vers];
        else if (rel.type === "ProductListing") {
          // Catalogue commun (plateforme) : un produit par organisation, au fournisseur fabriqué de l'organisation
          // (supprimé en cascade avec lui au nettoyage).
          const vendorId = (await fabriquer("Vendor", org)).ligne.id as string;
          data[f.name] = (await db.productListing.create({ data: { vendorId, sku: `t711-${org}-${n}-${Math.random().toString(36).slice(2, 8)}`, nomProduit: `${org === orgs.A ? MARQUEUR_A : MARQUEUR_B}-produit` } }))[vers as "id"];
        }
        else throw new Error(`FK requise vers un modèle de plateforme non géré : ${modele}.${f.name} → ${rel.type}`);
        continue;
      }
      if (!f.isRequired || f.hasDefaultValue) continue;
      data[f.name] = valeur(modele, f, org);
    }
    Object.assign(data, SURCHARGES[modele]?.(n) ?? {});

    const d = (prismaPourOrg(db, org) as unknown as Record<string, { create: (a: unknown) => Promise<Ligne>; findFirst: (a: unknown) => Promise<Ligne | null>; update: (a: unknown) => Promise<Ligne> }>)[delegueDe(modele)];
    let ligne: Ligne;
    let existante: Ligne | undefined;
    // Une seule ligne par organisation (organizationId @unique, ex. OrganizationSettings) : la ligne existante est
    // réutilisée et, dans A, marquée (puis restaurée par restaurerExistantes).
    const uniqueParOrg = m.fields.some((f) => f.name === "organizationId" && f.isUnique);
    const trouvee = uniqueParOrg ? await d.findFirst({ where: {} }) : null;
    if (!trouvee) ligne = await d.create({ data });
    else {
      existante = trouvee;
      const marques = Object.fromEntries(champsTexteLibres(modele).map((c) => [c, data[c]]));
      ligne = Object.keys(marques).length ? await d.update({ where: filtresCle(modele, trouvee).unique, data: marques }) : trouvee;
    }
    const fab: LigneFabriquee = { modele, org, ligne, existante, ...filtresCle(modele, ligne) };
    jeu.ordre.push(fab);
    return fab;
  }

  for (const modele of ORG_SCOPED_MODELS) {
    if (modele in NON_FABRIQUES) continue;
    for (const [nom, org] of [["A", orgs.A], ["B", orgs.B]] as const) {
      try {
        jeu[nom].set(modele, await fabriquer(modele, org));
      } catch (e) {
        jeu.echecs.push({ modele, org, erreur: (e as Error).message.split("\n").slice(-3).join(" ").slice(0, 400) });
      }
    }
  }
  return jeu;
}

/** Remet les lignes existantes réutilisées (marquées) dans leur état d'avant. */
export async function restaurerExistantes(db: PrismaClient, jeu: Jeu): Promise<void> {
  for (const l of [...jeu.A.values(), ...jeu.B.values()]) {
    if (!l.existante) continue;
    const champs = champsTexteLibres(l.modele);
    if (!champs.length) continue;
    const d = (prismaPourOrg(db, l.org) as unknown as Record<string, { update: (a: unknown) => Promise<unknown> }>)[delegueDe(l.modele)];
    await d.update({ where: l.unique, data: Object.fromEntries(champs.map((c) => [c, l.existante![c]])) });
  }
}
