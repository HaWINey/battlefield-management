# Exemple Construction CRM — image applicative Next.js (multi-étapes, sortie « standalone »)
#
#   deps     : node_modules complet (npm ci, lockfile)
#   build    : prisma generate + next build ; sert AUSSI d'image « outils » pour les scripts
#              ponctuels (tag crm-crm-app:outils, voir scripts/crm-script.sh)
#   migration: CLI prisma + tsx seulement (db push / seed au démarrage)
#   runner   : image de production, ~10 fois plus légère, utilisateur non-root
FROM node:20-alpine AS base
RUN apk add --no-cache openssl libc6-compat
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY app/package.json app/package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
# Polices + poppler aussi ici : l'image « outils » exécute du code qui génère PDF / images.
RUN apk add --no-cache fontconfig ttf-dejavu poppler-utils
COPY app/ ./
# Placeholders pour le build (remplacés au runtime par docker-compose / .env).
ENV DATABASE_URL="postgresql://placeholder:placeholder@localhost:5432/placeholder" \
    AUTH_SECRET="build-time-placeholder-change-at-runtime"
# Contrôle qualité AVANT le build : un test rouge = image refusée (rien n'arrive en prod cassé).
# tsc --noEmit vérifie TOUT le projet, tests compris (next build ne vérifie que le code de l'app ; étape 0 R1).
# next build fait ensuite le lint (bloquant). Puis : aucune fonction intérieure
# d'action() ne doit être joignable comme action serveur (src/server/action.ts).
# Tas de 8 Go pour next build : sa vérification des types dépassait les 4 Go par défaut (2026-11-30).
# Interface MCP Apps du configurateur 3D (paquet esbuild inséré dans la ressource ui://, lib/configurateur-3d/app-mcp).
RUN npx prisma generate && NODE_OPTIONS=--max-old-space-size=8192 npx tsc --noEmit && npx vitest run --reporter=dot \
 && node scripts/configurateur/construire-app-mcp.mjs \
 && NODE_OPTIONS=--max-old-space-size=8192 npx next build \
 && node scripts/verifier-actions-interieures.mjs .next/server

FROM base AS migration
WORKDIR /opt/outils
RUN npm install --no-audit --no-fund --omit=dev prisma@5.22.0 tsx@4.22.4 \
 && npm cache clean --force

FROM base AS runner
# fontconfig + ttf-dejavu : texte des plans convertis en image (sharp → PNG).
# poppler-utils (pdftoppm, pdfinfo) : PDF de plan → images (lib/pdf-images.ts).
# su-exec : l'entrypoint (root) prépare les volumes puis lance l'app en utilisateur « node ».
# postgresql16-client : psql + pg_dump (attente de la base, sauvegarde avant migration).
RUN apk add --no-cache fontconfig ttf-dejavu poppler-utils su-exec postgresql16-client ffmpeg
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 \
    PATH=/opt/outils/node_modules/.bin:$PATH

COPY --from=migration /opt/outils /opt/outils
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/prisma ./prisma
# Le seed (tsx prisma/seed.ts) importe bcryptjs : Next l'a intégré au bundle, on remet le module.
COPY --from=build --chown=node:node /app/node_modules/bcryptjs ./node_modules/bcryptjs
# Polices des PDF / DOCX de soumission (lues via process.cwd()/src/lib/pdf/polices).
COPY --from=build --chown=node:node /app/src/lib/pdf/polices ./src/lib/pdf/polices
# Gabarits des fabricants d'armoires (page de présentation xlsx de Milmonde), lus au runtime.
COPY --from=build --chown=node:node /app/templates ./templates

RUN mkdir -p /app/uploads && chown node:node /app/uploads

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "server.js"]
