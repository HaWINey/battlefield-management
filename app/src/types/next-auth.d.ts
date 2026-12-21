import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: string;
      /** Organisation active (T7.9) ; absente des jetons émis avant T7.9. */
      orgId?: string;
      /** Heure de la connexion (ms) : console de la plateforme limitée à 8 h (module 13 R4). */
      connecteLe?: number;
    plateforme?: boolean;
      /** Compte de la PLATEFORME (console seulement, aucune organisation). */
      plateforme?: boolean;
      /** Session support en cours (module 13 R16) : identité réelle et cible. */
      support?: import("@/lib/console/support-jeton").SupportSession;
    } & DefaultSession["user"];
  }

  interface User {
    role?: string;
    orgId?: string;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    uid?: string;
    role?: string;
    orgId?: string;
    connecteLe?: number;
    support?: import("@/lib/console/support-jeton").SupportJeton;
  }
}
