# Contribuer à Battlefield Management

**Français** · [English](CONTRIBUTING.md)

Merci de votre intérêt ! Les issues, idées et pull requests sont les bienvenues.

## Avant de commencer

- Pour un changement important, ouvrez d'abord une **issue** ou une **discussion** pour en parler.
- Pour une faille de sécurité, n'ouvrez **pas** d'issue publique : voir [SECURITY.md](SECURITY.fr.md).
- L'interface et les messages sont en **français (Québec)** ; le code (noms, commentaires) l'est aussi en grande partie.

## Préparer son environnement

Voir la section [Développement et tests](README.fr.md#développement-et-tests) du README (Node.js 20, PostgreSQL 16, `npm ci`,
`npx prisma migrate deploy`, `npm run dev`).

## Règles du code

- **Aucun secret, aucune donnée réelle** dans les commits : pas de `.env`, de clés d'API, de courriels, de numéros
  de téléphone ou d'adresses de vraies personnes. Utilisez `example.com`, `555-01xx` et l'entreprise fictive
  « Exemple Construction ».
- Schéma modifié → une **migration Prisma** dans le même commit (`npx prisma migrate dev --name <nom>`).
- Nouvelle variable d'environnement → déclarée dans `app/src/lib/config/variables.ts` **et** dans `.env.example`.
- Ajoutez ou adaptez les tests (Vitest) de ce que vous changez.
- Avant d'ouvrir la pull request : `cd app && npm run check` (types, lint, tests) doit passer.
- Une pull request = un sujet ; décrivez le pourquoi, et joignez une capture pour un changement visuel.

## Licence des contributions

Le projet est publié sous la **Sustainable Use License 1.0** et le propriétaire du projet peut aussi offrir
d'**autres licences** (revente, service hébergé). Pour que ce double régime reste possible :

En soumettant une contribution (code, documentation, fichiers), vous déclarez que vous en avez le droit et vous
**acceptez qu'elle soit distribuée sous la Sustainable Use License 1.0 et que le propriétaire du projet
puisse la reconcéder sous d'autres licences, y compris commerciales**. Vous conservez vos droits d'auteur.

Si vous ne pouvez pas accepter ces conditions, ne soumettez pas de contribution.

