# Rendu 3D sur le serveur (carte graphique RX 580) : Chromium sans écran, WebGL par ANGLE sur EGL (Mesa radeonsi).
# Ouvre la page /rendu-serveur du CRM (moteur du configurateur, sans données) et lui passe la scène à rendre.
FROM mcr.microsoft.com/playwright:v1.55.0-jammy
WORKDIR /srv
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY serveur.mjs ./
USER pwuser
ENV PORT=8095
EXPOSE 8095
HEALTHCHECK --interval=60s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:8095/sante').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "serveur.mjs"]
