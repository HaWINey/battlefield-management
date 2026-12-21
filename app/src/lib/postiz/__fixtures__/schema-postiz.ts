/**
 * Sous-ensemble FIDÈLE du schéma de Postiz (pg_dump --schema-only de postiz-db-local, 2026-11-20) : les trois tables
 * que le CRM écrit (Organization, User, UserOrganization) et leurs types. Sert aux tests d'intégration du lot I2 sur
 * une base jetable — jamais à la base de Postiz réelle. (La clé étrangère User.pictureId → Media est omise.)
 */
export const SCHEMA_POSTIZ = [
  `CREATE TYPE "Provider" AS ENUM ('LOCAL','GITHUB','GOOGLE','APPLE','FARCASTER','WALLET','GENERIC')`,
  `CREATE TYPE "Role" AS ENUM ('SUPERADMIN','ADMIN','USER')`,
  `CREATE TYPE "ShortLinkPreference" AS ENUM ('ASK','YES','NO')`,
  `CREATE TABLE "Organization" (
    id text NOT NULL PRIMARY KEY, name text NOT NULL, description text, "apiKey" text, "paymentId" text,
    "streakSince" timestamp(3), "createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL, "updatedAt" timestamp(3) NOT NULL,
    "deletedAt" timestamp(3), "allowTrial" boolean DEFAULT false NOT NULL, "isTrailing" boolean DEFAULT false NOT NULL,
    shortlink "ShortLinkPreference" DEFAULT 'ASK' NOT NULL)`,
  `CREATE TABLE "User" (
    id text NOT NULL PRIMARY KEY, email text NOT NULL, password text, "providerName" "Provider" NOT NULL, name text, "lastName" text,
    "isSuperAdmin" boolean DEFAULT false NOT NULL, bio text, audience integer DEFAULT 0 NOT NULL, "pictureId" text, "providerId" text,
    timezone integer NOT NULL, "createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL, "updatedAt" timestamp(3) NOT NULL,
    "lastReadNotifications" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL, "inviteId" text, activated boolean DEFAULT true NOT NULL,
    account text, "connectedAccount" boolean DEFAULT false NOT NULL, "lastOnline" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL,
    ip text, agent text, "deletedAt" timestamp(3), "sendSuccessEmails" boolean DEFAULT true NOT NULL,
    "sendFailureEmails" boolean DEFAULT true NOT NULL, "sendStreakEmails" boolean DEFAULT true NOT NULL, "timezoneName" text)`,
  `CREATE UNIQUE INDEX "User_email_providerName_key" ON "User" (email, "providerName")`,
  `CREATE TABLE "UserOrganization" (
    id text NOT NULL PRIMARY KEY, "userId" text NOT NULL REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    "organizationId" text NOT NULL REFERENCES "Organization"(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    disabled boolean DEFAULT false NOT NULL, role "Role" DEFAULT 'USER' NOT NULL,
    "createdAt" timestamp(3) DEFAULT CURRENT_TIMESTAMP NOT NULL, "updatedAt" timestamp(3) NOT NULL)`,
  `CREATE UNIQUE INDEX "UserOrganization_userId_organizationId_key" ON "UserOrganization" ("userId", "organizationId")`,
];
