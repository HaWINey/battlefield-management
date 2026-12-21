import NextAuth from "next-auth";
import { authConfig } from "@/auth.config";

export default NextAuth(authConfig).auth;

export const config = {
  // Toutes les adresses passent par le middleware (sauf les fichiers internes de Next), pour que
  // le verrou n° 1 du portail voie AUSSI les API et les chemins pointés (/api/files-raw/x.jpg).
  // Pour les autres comptes, /api et les ressources statiques restent laissés à eux-mêmes
  // (auth.config.ts) : même comportement qu'avant.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
