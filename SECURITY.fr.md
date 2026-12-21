# Politique de sécurité

**Français** · [English](SECURITY.md)

## Signaler une vulnérabilité

**N'ouvrez pas d'issue publique** pour une faille de sécurité.

Signalez-la en privé avec les **avis de sécurité GitHub** : onglet **Security** du dépôt →
**Report a vulnerability** (« Signaler une vulnérabilité »). Seuls les responsables du projet voient le rapport.

Indiquez si possible :

- la version ou le commit concerné ;
- la description de la faille et son impact (accès aux données d'une autre entreprise, élévation de rôle,
  contournement de l'approbation des actions MCP, injection, etc.) ;
- les étapes pour la reproduire ou une preuve de concept ;
- une piste de correction, si vous en avez une.

Nous accusons réception dès que possible et vous tenons au courant jusqu'à la correction. Merci de laisser un délai
raisonnable avant toute divulgation publique ; nous vous créditerons dans l'avis si vous le souhaitez.

## Versions prises en charge

Seule la dernière version de la branche principale reçoit des correctifs de sécurité.

## Bonnes pratiques d'installation

- Ne publiez jamais votre fichier `.env` ; générez des secrets forts (`openssl rand -base64 32`).
- Gardez l'application derrière un proxy HTTPS ; le port publié par défaut n'écoute que sur `127.0.0.1`.
- Activez la 2FA (`APP_ENCRYPTION_KEY`) pour les comptes administrateurs.
- En production, utilisez les rôles PostgreSQL restreints (`crm_app` avec RLS, `mcp_readonly`) décrits dans le README.
- Essayez les nouvelles versions en `APP_ENV=staging` (aucun envoi réel) avant la production.
