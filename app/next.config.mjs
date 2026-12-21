/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Image Docker légère : serveur autonome (.next/standalone, lancé par `node server.js`).
  output: "standalone",
  // Lint BLOQUANT au build (P9, 2026-11-06) : erreurs = build refusé ; avertissements tolérés.
  eslint: { dirs: ["src"] },
  // Landing publique (facultative) : conteneur séparé joint par LANDING_URL (sans LANDING_URL, « / » mène à la connexion).
  // « / » et ses ressources (/lp/…) y sont relayés AVANT les pages du CRM ; tout le reste reste au CRM.
  // Si la landing est arrêtée, « / » renvoie une erreur 502 : relancer le conteneur de la landing (ou régler LANDING_URL).
  async rewrites() {
    const landing = process.env.LANDING_URL;
    if (!landing) return { beforeFiles: [{ source: "/", destination: "/login" }] };
    return {
      beforeFiles: [
        { source: "/", destination: `${landing}/` },
        { source: "/lp/_next/:path*", destination: `${landing}/_next/:path*` },
        { source: "/lp/:path*", destination: `${landing}/lp/:path*` },
      ],
    };
  },
  // Fichiers du rendu réaliste du configurateur 3D (public/3d : textures, HDRI, modèles CC0) : immuables, gardés
  // 7 jours par le navigateur et Cloudflare ; CORS ouvert pour l'interface MCP Apps (servie par l'hôte, autre origine).
  // Un fichier remplacé doit changer de nom (sinon les navigateurs gardent l'ancien jusqu'à 7 jours).
  async headers() {
    return [
      {
        source: "/3d/:chemin*",
        headers: [
          { key: "Cache-Control", value: "public, max-age=604800" },
          { key: "Access-Control-Allow-Origin", value: "*" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // Section renommée « Clients » (2026-10-08) : /clients est l'adresse principale,
      // /contacts reste valide pour les anciens liens et signets (redirection permanente, 308).
      { source: "/contacts", destination: "/clients", permanent: true },
      // Réglages (engrenage, 2026-11) : anciennes pages → onglet de la fenêtre (temporaire, 307 ; la recherche suit).
      // GARDÉE sans redirection : /securite (2FA obligatoire, compte de la plateforme, liste blanche des rôles).
      // Le retour du OAuth Google (boîte de l'entreprise) arrive directement sur /reglages/courriel ; la boîte de la
      // PLATEFORME (console) reste sur /admin/courriel, sans redirection.
      { source: "/admin/entreprise", destination: "/reglages/entreprise", permanent: false },
      { source: "/admin/utilisateurs", destination: "/reglages/utilisateurs", permanent: false },
      { source: "/admin/journal", destination: "/reglages/journal", permanent: false },
      { source: "/securite/approbations", destination: "/reglages/approbations", permanent: false },
      { source: "/parametres/marque", destination: "/reglages/marque", permanent: false },
      { source: "/parametres/abonnement", destination: "/reglages/abonnement", permanent: false },
      { source: "/admin/gmail", destination: "/reglages/courriel", permanent: false },
      { source: "/parametres/integrations", destination: "/reglages/integrations", permanent: false },
      { source: "/terminal", destination: "/reglages/avance", permanent: false },
      // Planification (L2A-21) : les anciennes pages ouvrent directement leur onglet (?onglet=).
      { source: "/taches", destination: "/planification?onglet=taches", permanent: false },
      { source: "/agenda", destination: "/planification?onglet=agenda", permanent: false },
      // Boîte « À répondre » (L4-06) : l'ancien onglet Conversations de Clients et /conversations ouvrent /messages ;
      // une conversation ouvre la fiche du lead (même fil, même boîte de réponse).
      { source: "/conversations", destination: "/messages", permanent: false },
      { source: "/conversations/:id", destination: "/leads/:id", permanent: false },
      { source: "/clients", has: [{ type: "query", key: "tab", value: "conversations" }], destination: "/messages", permanent: false },
    ];
  },
  experimental: {
    // Cache du routeur côté navigateur (vitesse, 2026-11-20) : une page vue (ou préchargée au survol, voir
    // components/prechargement-intention.tsx) il y a moins de 30 s s'affiche sans aller-retour au serveur. « static »
    // (préchargement complet) ramené de 5 min à 30 s : jamais une liste de leads vieille de plus de 30 s. Toute action
    // serveur (revalidatePath / revalidateTag) et tout router.refresh() vident ce cache : une modification se voit tout de suite.
    staleTimes: { dynamic: 30, static: 30 },
    // src/instrumentation.ts : vérification de la configuration au démarrage.
    instrumentationHook: true,
    // Réponse des fournisseurs (soumission jointe jusqu'à 15 Mo, app/fournisseur/actions.ts) : défaut Next = 1 Mo.
    serverActions: { bodySizeLimit: "16mb" },
    // @react-pdf/renderer doit rester externe au bundle serveur.
    serverComponentsExternalPackages: ["@react-pdf/renderer", "pdf-parse", "sharp", "docx", "unzipper", "heic-decode", "libheif-js"],
  },
};

export default nextConfig;
