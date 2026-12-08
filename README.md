# Atelier

Appli web auto-hébergée (**Atelier**) pour gérer une bibliothèque de modèles 3D : fiches par modèle, métadonnées automatiques (licence, personnage, créateur, complétude), recherche multilingue, imprimantes et matières. Conception complète dans [Library 3d.md](./Library%203d.md).

> **État : squelette V1a.** Robot d'inventaire fonctionnel + API minimale. L'interface arrive ensuite.
>
> Le nom `atelier` est déjà pris sur npm et comme org GitHub ; le projet sera publié sous un compte personnel (ex. `votre-compte/atelier`).

## Structure

```
app/                  Interface Nuxt (Vue 3) — placeholder pour l'instant
server/
  api/                API REST (health, models…)
  utils/db.ts         SQLite (better-sqlite3) + FTS5 trigramme (japonais/CJK)
robot/
  index.ts            Point d'entrée : scan au démarrage puis chaque nuit
  inventory.ts        Inventaire des dossiers de modèle (profondeur configurable)
  licenses.ts         Dictionnaire de licences construit par le robot
  meta.ts             Lecture/écriture des .meta3d.json (source de vérité, verrous)
Dockerfile            Un conteneur : Nitro + robot
docker-compose.yml    Montage Unraid (parts, arrivee, appdata)
```

## Démarrage en développement

```bash
cp .env.example .env   # ajuster les chemins
npm install
npm run dev            # interface sur http://localhost:3000
npm run robot -- --once  # un passage d'inventaire complet
```

Le robot écrit un `.meta3d.json` caché dans chaque dossier de modèle et alimente l'index SQLite (reconstructible). Il n'écrit rien d'autre dans la bibliothèque.

## Docker

```bash
docker compose up --build -d
```

## Principes fermes (rappel)

- L'appli ne supprime jamais un fichier de la bibliothèque ; aucun hachage dans `parts`.
- Toute correction manuelle est verrouillée et jamais écrasée par le robot.
- Aucun code de slicer repris ; export par téléchargement en un clic.