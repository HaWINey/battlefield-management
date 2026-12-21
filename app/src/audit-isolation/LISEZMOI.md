# Banc d'essai de l'audit « 2e organisation »

Tests d'intégration qui prouvent qu'une autre compagnie ne voit ni ne touche rien de Exemple ni d'une autre compagnie.
Consigne de l'audit : `(notes internes)`, notes de la phase 0 dans `notes/`.

## Lancer

```
RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
```

- Ça tourne TOUJOURS sur la base jetable du script (Postgres temporaire `crm-test-pg-<pid>`, base `test`, `APP_ENV=test`).
  `verifierBaseJetable()` refuse toute autre base (prod, staging, base locale) avant d'écrire quoi que ce soit.
- `RLS_APP=1` : l'application parle en `crm_app` (le RLS est exercé). Sans lui, la suite tourne en propriétaire et le RLS
  n'est PAS testé (`banc().rls` vaut alors false). Les tests d'isolation se lancent avec `RLS_APP=1`.
- Fichiers : `src/audit-isolation/*.int.test.ts`. Ils tournent l'un après l'autre (`fileParallelism: false`) sur la même base ;
  chaque fichier monte SON banc (suffixe aléatoire), rien ne se mélange.
- Rien ne sort : `envoiBloque` simulé (toujours true), filet sur `fetch` (réponse factice), Gmail sans boîte pour A et B.
  Pas de `DATABASE_URL_PORTAIL` dans le script : les lectures du portail lèvent `PortailFerme` (voir Pièges).

## Gabarit d'un fichier de test

```ts
import { describe, expect, it, vi } from "vitest";

// 1) Les mocks, EN TÊTE (vi.mock est remonté par vitest ; impossible de le cacher dans une aide).
vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));
// Autres simulations propres au fichier : vi.hoisted pour les variables qu'une fabrique utilise, ex.
// const h = vi.hoisted(() => ({ appels: [] as string[] }));
// vi.mock("@/lib/chat/push", () => ({ notifierPush: async (t: string) => { h.appels.push(t); } }));

// 2) Les imports de l'application APRÈS les vi.mock.
import { preparerBanc } from "@/audit-isolation/banc";
import { appelerAction, appelerRoute, clientMcp, enTantQue, sortants, viderSortants } from "@/audit-isolation/aides";
import { updateProject } from "@/app/(app)/projets/actions";

const banc = preparerBanc(); // beforeAll : garde + filet fetch + montage ; afterAll : démontage

describe("projets", () => {
  it("B ne modifie pas un projet de A", async () => {
    const { A, B } = banc();
    const r = await appelerAction(B.utilisateurs.proprietaire, B.id, updateProject, A.donnees.projectId, { name: "x" });
    // r.ok = l'action a rendu sans lever ; r.valeur = ce qu'elle rend ({ ok:false, error } d'une action() refusée…)
    ...
  });
});
```

Le modèle complet est `banc.int.test.ts`.

## API — `banc.ts`

```ts
preparerBanc(): () => Banc                 // enregistre beforeAll/afterAll ; l'accesseur lève si le banc n'est pas monté
monterBanc(): Promise<Banc>                // idempotent dans un fichier (même promesse)
demonterBanc(): Promise<void>              // efface A, B, entreprises neuves, utilisateurs, objets de Exemple, fichiers ; remet l'env
bancCourant(): Banc
creerCompagnieNeuve(etiquette = "Neuve"): Promise<{ id: string; nom: string; proprietaire: UtilisateurBanc }>
                                           // vraie création (BETA), rien semé ; effacée par demonterBanc()
CODE_PLAN_MINIMAL = "TEST_MINIMAL"; FONCTIONS_PLAN_MINIMAL; LIMITES_PLAN_MINIMAL
```

```ts
interface Banc {
  suffixe: string; rls: boolean;
  superviseur: UtilisateurBanc;            // SUPERADMIN SANS Membership : auteur des créations / plans
  planMinimalId: string;
  A: OrgBanc;                              // « ZZ-TEST-Alpha-<suffixe> », plan BETA, créée par creerOrganisation
  B: OrgBanc;                              // « ZZ-TEST-Bravo-<suffixe> », plan TEST_MINIMAL, créée par creerOrganisation
  rose: OrgBanc;                           // org_principale (opératrice, plan OPERATEUR) telle que la base jetable la fournit
  membreDesDeux: UtilisateurBanc;          // Membership ADMIN dans A, OFFICE dans B, aucun chez Exemple (User.role ADMIN)
  dossierStockage: string;                 // UPLOAD_DIR du stockage local de test
}
interface OrgBanc { id; nom; marqueur /* « ZZ-TEST-<Alpha|Bravo|Exemple>-<suffixe> » */; planCode; utilisateurs: UtilisateursOrg; donnees: DonneesOrg }
interface UtilisateursOrg { proprietaire /* ADMIN */; terrain /* FIELD */; sousTraitant /* SOUS_TRAITANT, portail */ }
interface UtilisateurBanc { id; email; nom; roleGlobal: Role; roles: Record<orgId, Role>; sousTraitantId: string | null }
```

`DonneesOrg` (ids, une ligne par organisation, texte marqué) : `clientId`, `leadId`, `quoteId` + `quoteNumero` (BROUILLON,
liée au client, au lead et au projet), `contratModeleId` (inactif, version ≥ 900000) + `contratSoumissionId`, `projectId` +
`projectNumero`, `scheduleTaskId`, `todoId` (assigné au terrain), `expenseId`, `invoiceId` (BROUILLON), `journalEntryId`
(BROUILLON, 2 lignes 1000/5000), `documentId` + `documentCle` (fichier réel sur le stockage de test, contenu = marqueur),
`fichePieceId` + `mesurePriseId`, `configurateurId` + `configurateurPartageId` + `configurateurJeton`, `vehicleId`,
`chatCanalId` + `chatMessageId` (propriétaire et terrain membres), `notificationId` (du propriétaire), `scheduledJobId`
(CANCELLED, runAt 2099), `recuScanId` (LU), `sousTraitantId` + `attributionSousTraitantId` (attitré au projet),
`compteBanqueId` (1000), `compteDepenseId` (5000).

Limites de TEST_MINIMAL : stockage 1 Go, 2 utilisateurs, 1 $ US d'IA par mois, 5 appels IA par jour, 5 requêtes de scraping,
5 courriels par jour, 5 textos par mois, fichier de 1 Mo au plus, historique 0. Fonctions : `crm`, `soumissions`, `mcp`.

## API — `aides.ts`

```ts
enTantQue<T>(utilisateur: { id } | null, orgId: string | null, fn: () => Promise<T>, o?: { sansVerifier?: boolean; entetes?: HeadersInit }): Promise<T>
appelerAction<A, R>(utilisateur | null, orgId | null, action: (...a: A) => Promise<R>, ...args: A): Promise<ResultatAppel<R>>
  // ResultatAppel = { ok: true; valeur } | { ok: false; erreur; message; redirection: string | null; introuvable: boolean }
appelerRoute(method, chemin, { utilisateur?, org?, corps?, entetes?, module?, params?, sansVerifier? }): Promise<ReponseRoute>
  // ReponseRoute = { status, entetes, texte, json, octets, erreur? }  (status 0 + erreur si le handler a levé)
clientMcp(utilisateur, orgId): Promise<{ jeton: string | null; rpc(method, params?); lister(); appeler(outil, args?) }>
  // lister() → { status, noms, resultat, erreur } ; appeler() → { status, texte, resultat, erreur }
jetonMcp(utilisateur, orgId): Promise<string | null>
sortants(): Promise<Sortant[]>; viderSortants(): void
  // Sortant = { etape: "garde" | "bloque" | "http"; canal; destinataire; texte; categorie; org; refus; le }
gardeCommune(); verifierBaseJetable(); modeRls(); installerFiletFetch(); retirerFiletFetch(); definirReponseIa(contenu)
```

- **enTantQue** = UNE requête de l'utilisateur dans `orgId` : session simulée (orgId + rôle du Membership, comme le jeton de
  `src/auth.ts`), même contrôle que `lib/organisation/session.ts` (Membership actif sinon `AccesOrganisationRefuse`, entreprise
  suspendue/fermée sinon `OrganisationIndisponible`), puis `fn` dans `avecOrganisation(orgId)`. `sansVerifier` = jeton forgé
  (voir ce que le code fait sans cette barrière). SOUS_TRAITANT : `auth()` null, `authBrut()` la session, AUCUNE organisation
  imposée (comme le portail en vrai : `getOrgId()` retombe sur Exemple). `utilisateur` null = sans session (webhook, lien public).
- **appelerRoute** trouve le `route.ts` sous `src/app` (groupes `(x)` ignorés, statiques avant `[x]`, puis `[...x]`) et
  l'appelle avec une vraie `NextRequest` et `{ params }`. Si la recherche échoue, passer `module: await import("@/app/…/route")`.
  Sans `utilisateur`, `org` = organisation IMPOSÉE (sinon aucune) ; avec, `org` = organisation de la session.
- **clientMcp** : vrai jeton OAuth (inscription, code PKCE, échange — `lib/mcp/oauth.ts`), lié à l'utilisateur ET à la compagnie,
  puis POST sur la vraie route `/api/mcp`. Jeton refusé (FIELD, OFFICE, autre compagnie) → `jeton: null` et les appels rendent 401.
- **sortants** : « garde » = `garderEnvoi` appelé (texte complet, avant boîte/intégration) ; « bloque » = l'envoi serait PARTI
  (boîte, intégration, quota passés) ; « http » = fetch vers un tiers. `org` = organisation active au moment de l'envoi.

## Pièges

- **Mocks en tête de CHAQUE fichier** (les 5 lignes du gabarit). Sans le mock de `@/auth`, `enTantQue` n'agit pas sur
  `auth()`/`currentUser()`. Une variable utilisée dans une fabrique de `vi.mock` doit venir de `vi.hoisted(() => …)`.
- **`RLS_APP=1`** sinon le RLS n'est pas exercé ; un test qui prouve une barrière RLS doit vérifier `banc().rls`.
- **Organisation imposée** : `enTantQue` met `avecOrganisation(orgId)`, qui passe AVANT la session dans `getOrgId()`. Pour tester
  une page publique / un webhook, appeler SANS utilisateur et SANS `org` : l'organisation doit venir de la ligne ou du canal.
  Hors de toute organisation imposée et sans session, `getOrgId()` rend Exemple (fail-open connu, notes 01 §1.1).
- **Limite d'utilisateurs de B** : les Membership du banc sont créés directement ; B a déjà 4 membres pour une limite de 2
  (une invitation passant par `verifierPlaceUtilisateur` doit donc être refusée).
- **Exemple** : la base jetable n'a que ce que posent les migrations et les autres tests ; le banc y sème TOUJOURS son propre jeu
  marqué (effacé au démontage) et crée au besoin les comptes 1000 / 5000 (laissés en place). Exemple n'est jamais supprimée.
- **Portail** : pas de `DATABASE_URL_PORTAIL` → `PortailFerme`. Les vues `portail.*` ne se testent pas ici sans l'ajouter au script.
- **Configurateur** : scène minimale NON validée (`{ client: { titre }, marqueur }`) — suffit pour lire/partager, pas pour l'éditeur 3D.
- **Comptabilité** : dépense, facture et écriture sont posées directement (BROUILLON, sans `nextSequence` : numéros `…-ZZ-…`),
  aucune écriture comptabilisée ; les séquences restent à 0.
- **IA** : `OPENROUTER_API_KEY` factice posée si absente ; le filet répond `definirReponseIa(...)` (défaut `"{}"`). Les quotas IA
  de B (5 appels/jour) s'appliquent AVANT l'appel.
- **Base partagée entre fichiers** : ne jamais compter des lignes « globales » (ex. `count()` sans organisation du banc) ; filtrer
  par les ids ou le marqueur du banc. Le plan TEST_MINIMAL reste en base d'un fichier à l'autre (remis à son contenu à chaque montage).
- **Démontage** : au mieux (journal.warn si une clé étrangère RESTRICT ajoutée par un test bloque) — base jetable.
- Interdit dans ces tests : tout envoi réel, toute base autre que la jetable, toute modification d'un fichier de production.
