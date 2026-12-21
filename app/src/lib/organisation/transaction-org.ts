/**
 * Clé de la méthode « $transaction pour une organisation donnée » du client de l'application (lib/prisma.ts).
 * prismaPourOrg (contexte.ts) l'appelle pour que la transaction pose app.org_id de SON organisation (RLS, rôle crm_app).
 * Module à part : contexte.ts et prisma.ts l'importent sans cycle.
 */
export const TRANSACTION_ORG = Symbol.for("crm.transactionOrg");
