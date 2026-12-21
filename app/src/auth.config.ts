import type { NextAuthConfig } from "next-auth";
import { decisionSousTraitant, MESSAGE_REFUS_API } from "@/lib/portail/chemins";
import { ecritureAnonymeRefusee } from "@/lib/securite/ecriture-anonyme";
import { accueilDuRole, apiPermise, pagePermise, sessionExpiree } from "@/lib/securite/permissions";
import { decisionPlateforme } from "@/lib/console/plateforme-chemins";
import { ecritureRefuseeEnSupport, expirerSupport, supportPourSession, type JetonSupportable, type SupportSession } from "@/lib/console/support-jeton";

// Configuration de base, compatible Edge (utilisée par le middleware).
// Les providers (qui touchent Prisma/bcrypt) sont ajoutés dans src/auth.ts.
export const authConfig = {
  pages: {
    signIn: "/login",
  },
  session: { strategy: "jwt" },
  trustHost: true,
  callbacks: {
    authorized({ auth, request }) {
      const { nextUrl } = request;
      const isLoggedIn = !!auth?.user;
      const isOnLogin = nextUrl.pathname.startsWith("/login");

      // VERROU N° 1 du portail : un compte sous-traitant ne passe QUE par la liste blanche
      // (lib/portail/chemins.ts), pages ET API. Testé AVANT toute autre règle.
      if ((auth?.user as { role?: string } | undefined)?.role === "SOUS_TRAITANT") {
        // Écriture vers une PAGE (= appel d'action serveur, en-tête Next-Action OU formulaire $ACTION_ID_) :
        // SEULEMENT depuis le portail. Ailleurs, même sur une page publique (/partage/…), le paquet de la
        // page peut contenir des actions du CRM. Les API restent jugées par la liste blanche.
        const ecriturePage = !["GET", "HEAD", "OPTIONS"].includes(request.method.toUpperCase()) && !nextUrl.pathname.startsWith("/api/");
        const d = ecriturePage && !(nextUrl.pathname === "/portail" || nextUrl.pathname.startsWith("/portail/"))
          ? "refuse"
          : decisionSousTraitant(nextUrl.pathname);
        if (d === "permis") return true;
        if (d === "refuse") {
          return new Response(JSON.stringify({ error: MESSAGE_REFUS_API }), {
            status: 403,
            headers: { "content-type": "application/json; charset=utf-8" },
          });
        }
        return Response.redirect(new URL("/portail", nextUrl));
      }

      // Session support EN LECTURE SEULE (module 13 R16) : aucune écriture (action serveur ou API), sauf la fin de session.
      const support = (auth?.user as { support?: SupportSession } | undefined)?.support;
      if (ecritureRefuseeEnSupport(support, request.method, nextUrl.pathname)) {
        return new Response(JSON.stringify({ error: "Session support en lecture seule : aucune modification permise." }), {
          status: 403,
          headers: { "content-type": "application/json; charset=utf-8" },
        });
      }

      // Compte de la PLATEFORME (aucune organisation, décision de l'admin du 2026-11-16) : console, 2FA et API de la plateforme
      // SEULEMENT ; tout le reste (CRM d'une entreprise) → /admin. Il n'a aucune donnée d'entreprise hors du mode Conformité.
      if ((auth?.user as { plateforme?: boolean } | undefined)?.plateforme) {
        const decision = decisionPlateforme(nextUrl.pathname);
        if (decision === "permis") {
          const doit2fa = (auth?.user as { doit2fa?: boolean } | undefined)?.doit2fa;
          if (doit2fa && nextUrl.pathname !== "/securite" && !nextUrl.pathname.startsWith("/api/")) return Response.redirect(new URL("/securite", nextUrl));
          return true;
        }
        if (decision === "refuse") {
          return new Response(JSON.stringify({ error: "Compte de la plateforme : aucune donnée d'entreprise." }), { status: 403, headers: { "content-type": "application/json; charset=utf-8" } });
        }
        return Response.redirect(new URL("/admin", nextUrl));
      }

      // Vendeur porte-à-porte (plan 18 §8) : session de 12 h au plus (téléphone perdu = session courte). Au-delà : fin de
      // session (témoin effacé) et reconnexion ; les API répondent 401.
      if (isLoggedIn && sessionExpiree(auth?.user as { role?: string; connecteLe?: number }, Date.now())
        && !nextUrl.pathname.startsWith("/api/session/fin") && !nextUrl.pathname.startsWith("/api/auth")) {
        if (nextUrl.pathname.startsWith("/api/")) {
          return new Response(JSON.stringify({ error: "Session expirée : reconnectez-vous." }), { status: 401, headers: { "content-type": "application/json; charset=utf-8" } });
        }
        return Response.redirect(new URL("/api/session/fin?raison=expiree", nextUrl));
      }

      // Fin de session support : toujours permise, quel que soit le rôle incarné (liste blanche d'API des rôles de l'étape 0).
      if (support && nextUrl.pathname === "/api/plateforme/support/fin") return true;

      // Landing publique (conteneur bm-landing, relayé par next.config.mjs) : ressources et formulaire de démo
      // (/lp/api/demo, POST anonyme). Aucune action serveur du CRM n'y est servie. Placé APRÈS les verrous
      // portail / support / plateforme et AVANT le refus des écritures anonymes.
      if (nextUrl.pathname.startsWith("/lp/")) return true;

      // Sans session : aucune écriture vers une page (= aucun appel d'action serveur), sauf pages
      // publiques à actions signées. Voir lib/securite/ecriture-anonyme.ts (faille /partage).
      if (!isLoggedIn && ecritureAnonymeRefusee(request.method, nextUrl.pathname)) {
        return new Response("Accès refusé.", { status: 403, headers: { "content-type": "text/plain; charset=utf-8" } });
      }

      // Les routes /api gèrent elles-mêmes leur authentification (comportement inchangé :
      // avant le portail, le middleware ne les voyait pas du tout).
      if (nextUrl.pathname.startsWith("/api/")) {
        // Rôles de l'étape 0 (CHARGE_PROJET, COMPTABLE) : liste blanche d'API (lib/securite/permissions.ts).
        if (isLoggedIn && !apiPermise((auth?.user as { role?: string } | undefined)?.role, nextUrl.pathname)) {
          return new Response(JSON.stringify({ error: "Accès refusé." }), {
            status: 403,
            headers: { "content-type": "application/json; charset=utf-8" },
          });
        }
        return true;
      }
      // Ressources statiques (logo, polices…) : hors middleware avant le portail, inchangé.
      if (/\.[^/]+$/.test(nextUrl.pathname)) return true;

      // Activation d'un compte du portail (lien à usage unique, avant toute connexion).
      if (nextUrl.pathname.startsWith("/portail-activation/")) return true;
      // Invitation du propriétaire d'une nouvelle entreprise (lien à usage unique, avant toute connexion — T13.5).
      if (nextUrl.pathname.startsWith("/invitation/")) return true;
      // Export des données d'une entreprise fermée (lien signé 7 jours + mot de passe du propriétaire — module 13 R17).
      if (nextUrl.pathname.startsWith("/export/")) return true;

      // Pages publiques client (liens signés HMAC — la signature fait office d'accès)
      if (nextUrl.pathname.startsWith("/soumission/")) return true;
      // Liens de partage de fichiers (jeton aléatoire, révocable, expirant — lib/fichiers/partage.ts)
      if (nextUrl.pathname.startsWith("/partage/")) return true;
      // Suivi des partenaires : « Ça m'intéresse » / désabonnement (liens HMAC — lib/partenaires/liens.ts)
      if (nextUrl.pathname.startsWith("/partenaire/")) return true;
      // Carte d'affaires QR des vendeurs porte-à-porte : « Je veux une estimation » (organisation du slug, fonction exigée — plan 18 T7.3)
      if (nextUrl.pathname.startsWith("/v/")) return true;
      // Demande de prix aux sous-traitants : « Vos tarifs » / désabonnement (liens HMAC — lib/sous-traitants/liens-prix.ts)
      if (nextUrl.pathname.startsWith("/sous-traitant/")) return true;
      // Infolettre : « Bloquer l'envoi » (L'admin) et désabonnement (liens HMAC — lib/infolettre/liens.ts)
      if (nextUrl.pathname.startsWith("/infolettre/")) return true;
      // Demande de prix aux fournisseurs de matériaux : réponse / désabonnement (liens HMAC — lib/fournisseurs/demande-prix.ts)
      if (nextUrl.pathname.startsWith("/fournisseur/")) return true;

      // Réservation de rendez-vous en ligne (lien signé HMAC par lead — lib/visualiseur/rdv-public.ts)
      if (nextUrl.pathname.startsWith("/rdv/")) return true;
      // Vidéo « Préparer notre première rencontre » envoyée dans le rappel de 24 h (lien signé HMAC — lib/rencontre/video.ts)
      if (nextUrl.pathname.startsWith("/rencontre/")) return true;
      // Avis du client sur la direction proposée (rendus + matériaux, lien signé HMAC — lib/materiaux/avis.ts)
      if (nextUrl.pathname.startsWith("/apercu/")) return true;
      // Configurateur 3D du client (jeton aléatoire de 32 octets, révocable, expirant — lib/configurateur-3d/serveur/service.ts)
      if (nextUrl.pathname.startsWith("/c/")) return true;
      // Conception 3D en lecture seule, SANS action : lien anonyme d'un sous-traitant (HMAC par réponse de demande de prix,
      // expirant, révocable — lib/sous-traitants/conception-3d.ts) et conception de référence signée (HMAC de la soumission
      // — lib/configurateur-3d/serveur/signature.ts). Pas dans PAGES_A_ACTIONS_PUBLIQUES : toute écriture y reste refusée.
      if (nextUrl.pathname.startsWith("/conception/")) return true;
      // Page de rendu du service crm-rendu3d (moteur 3D sans données, la scène arrive par le service) : réseau
      // Docker interne seulement (hôte « crm-app »), introuvable de l'extérieur.
      if (nextUrl.pathname === "/rendu-serveur") {
        return /^crm-app(:\d+)?$/.test(request.headers.get("host") ?? "") ? true : new Response("Introuvable.", { status: 404 });
      }
      // Suivi du projet pour le client, lecture seule (lien signé HMAC du projet — lib/projects/suivi-client.ts)
      if (nextUrl.pathname.startsWith("/suivi/")) return true;
      // Tablette de pointage appairée (L5-08) : page SANS action serveur ; tout passe par /api/kiosque/* (témoin de
      // l'appareil, jeton haché en base — lib/kiosque/appareil.ts). Pas dans PAGES_A_ACTIONS_PUBLIQUES.
      if (nextUrl.pathname === "/borne") return true;

      // Métadonnées OAuth du connecteur MCP (Claude) : publiques par nature (RFC 8414 / 9728).
      if (nextUrl.pathname.startsWith("/.well-known/")) return true;

      // Landing page publique et ses pages légales.
      if (
        nextUrl.pathname === "/" ||
        nextUrl.pathname === "/confidentialite" ||
        nextUrl.pathname === "/conditions"
      ) {
        return true;
      }

      if (isOnLogin) {
        if (isLoggedIn) return Response.redirect(new URL(accueilDuRole((auth?.user as { role?: string } | undefined)?.role), nextUrl));
        return true;
      }
      // 2FA obligatoire pas encore activée (étape 0 R9) : seule la page /securite est ouverte.
      if (isLoggedIn && (auth?.user as { doit2fa?: boolean } | undefined)?.doit2fa && nextUrl.pathname !== "/securite") {
        return Response.redirect(new URL("/securite", nextUrl));
      }
      // Rôles de l'étape 0 (CHARGE_PROJET, COMPTABLE) : liste blanche de pages (lib/securite/permissions.ts).
      if (isLoggedIn && !pagePermise((auth?.user as { role?: string } | undefined)?.role, nextUrl.pathname)) {
        return Response.redirect(new URL(accueilDuRole((auth?.user as { role?: string } | undefined)?.role), nextUrl));
      }
      return isLoggedIn;
    },
    jwt({ token, user }) {
      if (user) {
        token.role = (user as { role?: string }).role;
        token.uid = (user as { id?: string }).id;
        token.doit2fa = (user as { doit2fa?: boolean }).doit2fa === true;
        // Organisation active (T7.9) choisie à la connexion ; absente des jetons d'avant T7.9 → opératrice.
        const orgId = (user as { orgId?: string }).orgId;
        if (orgId) token.orgId = orgId;
        // Heure de la connexion (console de la plateforme : 8 h au plus, module 13 R4).
        token.connecteLe = Date.now();
        // Compte de la PLATEFORME (aucune organisation) : console seulement.
        if ((user as { plateforme?: boolean }).plateforme) token.plateforme = true;
      }
      // Session support (R16) expirée → identité réelle, à CHAQUE lecture du jeton (middleware compris).
      return expirerSupport(token as JetonSupportable) as typeof token;
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.uid as string;
        session.user.role = token.role as string;
        (session.user as { doit2fa?: boolean }).doit2fa = token.doit2fa === true;
        if (token.orgId) (session.user as { orgId?: string }).orgId = token.orgId as string;
        if (typeof token.connecteLe === "number") (session.user as { connecteLe?: number }).connecteLe = token.connecteLe;
        if (token.plateforme === true) (session.user as { plateforme?: boolean }).plateforme = true;
        // Module 13 R15/R17 : portail d'une entreprise suspendue ou fermée (posé par le rappel jwt de src/auth.ts).
        if (token.portailSuspendu === true) (session.user as { portailSuspendu?: boolean }).portailSuspendu = true;
        const support = supportPourSession((token as JetonSupportable).support);
        if (support) (session.user as { support?: SupportSession }).support = support;
      }
      return session;
    },
  },
  providers: [],
} satisfies NextAuthConfig;
