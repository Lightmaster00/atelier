# Contribuer à Atelier

Merci de ton intérêt ! Atelier est une appli web auto-hébergée pour gérer une bibliothèque de modèles 3D. Conception complète : [Library 3d.md](./Library%203d.md).

## Licence

Le serveur est publié sous **AGPL-3.0** (voir [LICENSE](./LICENSE)). Toute contribution externe implique l'accord de céder les droits de reproduction sur la version communautaire (CLA simple : ton contribute note « ICGA » dans le message de commit).

## Règles fermes du projet

Ces règles ne sont pas négociables — une PR qui les viole sera refusée :

- L'appli **ne supprime jamais** un fichier de la bibliothèque. Un rangement depuis le dossier d'arrivée est un déplacement vérifié (taille identique avant de retirer la source).
- **Aucun hachage** des fichiers de la bibliothèque existante ; seuls les fichiers entrants (dossier d'arrivée, imports) sont hashés, pour détecter les doublons.
- Toute correction manuelle est **verrouillée** et jamais écrasée par le robot.
- **Aucun code de slicer** (OrcaSlicer ou autre) n'est repris dans l'appli. Un slicer intégré n'est pas prévu.
- Aucune donnée propre à un utilisateur dans le code : chemins, imprimantes, structure de bibliothèque sont des réglages ou des fichiers de données.

## Environnement de développement

Node 22+ recommandé (le conteneur utilise node:22).

```bash
npm install
cp .env.example .env   # ajuster les chemins vers une fausse bibliothèque
npm run dev            # interface sur http://localhost:3000
npm run robot -- --once  # un passage d'inventaire complet
```

Le robot écrit un `.meta3d.json` caché dans chaque dossier de modèle et alimente l'index SQLite (reconstructible). Pour tester sans risquer ta vraie bibliothèque, monte un dossier de test.

## Structure

- `app/` — interface Nuxt (Vue 3), une page par écran
- `server/api/` — API REST (toute l'interface passe par elle)
- `shared/` — base SQLite (FTS5 trigramme) et géométrie STL, partagés entre l'API et le robot
- `robot/` — inventaire, dictionnaire de licences auto-construit, dossier d'arrivée

## Conventions

- TypeScript partout ; commentaires en français comme le reste du projet.
- Une route API = un fichier dans `server/api/` (convention Nitro).
- Les modifications de schéma passent par `shared/db.ts` (`CREATE TABLE IF NOT EXISTS` + `ALTER` tolérants à l'erreur).
- Teste ton changement sur une fausse bibliothèque avant de proposer ; décris le test dans la PR.

## Dictionnaire de licences

Le dictionnaire est un fichier de données généré et enrichi par le robot (`appdata/license-dictionary.json`). Les ajouts de licences et d'alias sont les bienvenues en PR, avec un exemple de nom de dossier réel.