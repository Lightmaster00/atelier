# Atelier

Appli web auto-hébergée (**Atelier**) pour gérer une bibliothèque de modèles 3D : fiches par modèle, métadonnées automatiques (licence, personnage, créateur, complétude), recherche multilingue, imprimantes et matières. Conception complète dans [Library 3d.md](./Library%203d.md).

> **État : V1a + V1b complètes en socle.** Robot (inventaire, types, variantes, complétude, dossier d'arrivée, suggestion IA Ollama optionnelle), API REST authentifiée (~30 endpoints), interface 10 pages avec visionneuse 3D STL et QR bobines, comptes administrateur/membres + jetons par appareil, interface bilingue FR/EN (sélecteur dans la barre supérieure). Restent : OrcaSlicer CLI optionnel, V2 (parc, entretien, coûts).
>
> Le nom `atelier` est déjà pris sur npm et comme org GitHub ; le projet est publié sous [github.com/Lightmaster00/atelier](https://github.com/Lightmaster00/atelier), avec l'image Docker sur GHCR (`ghcr.io/lightmaster00/atelier`).

## Structure

```
app/pages/            Interface Nuxt : index (bibliothèque), models/[id] (fiche),
                      materiaux, imprimantes, historique, files (queues), reglages
app/i18n/             Dictionnaires FR (référence) et EN + composable useI18n
server/api/           API REST : models, facets, scan, queue/tidy, printers,
                      presets, materials, prints, estimate, export, file,
                      decoupes/upload, settings, spoolman/import
shared/
  db.ts               SQLite (better-sqlite3) + FTS5 trigramme — API et robot
  geometry.ts         STL/OBJ/3MF → boîte englobante, volume, « ça rentre », échelle max
robot/
  index.ts            Scan au démarrage puis chaque nuit + surveillance arrivée
  inventory.ts        Inventaire : fichiers, variantes, type, complétude, géométrie
  licenses.ts         Dictionnaire de licences auto-construit (Info.nfo, parenthèses)
  types.ts            Classification (Miniature JDR, Buste, Chibi, Déco…)
  variants.ts         Variantes reconnues (Supported, SFW, échelles 1/4–1/24…)
  completeness.ts     Complet / Incomplet x/y / trous numérotés / paires G-D
  arrivee.ts          Dossier d'arrivée : extraction zip, rangement auto ou file
  meta.ts             .meta3d.json — source de vérité, verrous manuels
Dockerfile            Un conteneur : Nitro + robot
docker-compose.yml    Montage Unraid (parts, arrivee, appdata)
```

## Démarrage (Docker uniquement)

L'application tourne dans **un seul conteneur Docker** qui porte l'interface, l'API et le robot. Pas besoin de Node ni de npm pour l'utiliser.

```bash
docker compose up --build -d     # puis http://localhost:3000
```

Avant : ajuster les chemins dans `docker-compose.yml` (bibliothèque, arrivée, appdata) — par défaut ceux d'Unraid :

- `/mnt/user/medias/library/print` → bibliothèque + dossier d'arrivée
- `/mnt/user/appdata/atelier` → base SQLite, dictionnaire de licences, cache

Le robot écrit un `.meta3d.json` caché dans chaque dossier de modèle et alimente l'index SQLite (reconstructible). Il n'écrit rien d'autre dans la bibliothèque.

Au premier lancement, la page de connexion propose de **créer le compte administrateur** (installation guidée). Les membres consultent, impriment et enregistrent ; l'administrateur gère machines, réglages, matériaux et rangements. Des jetons d'accès par appareil (`Réglages` → API) permettent aux outils tiers et à l'appli mobile future de s'y brancher.

> Les scripts npm (`npm run dev`, `npm run robot`, `npm test`) existent pour les contributeurs qui modifient le code, pas pour l'usage quotidien. La suite de tests couvre la géométrie STL, les règles du robot (types, variantes, complétude) et les parseurs Spoolman.

## Publication (open source)

- Licence : **AGPL-3.0** ([LICENSE](./LICENSE)), contribution sous CLA simple — voir [CONTRIBUTING.md](./CONTRIBUTING.md).
- Modèle Unraid : [atelier.xml](./atelier.xml), pointant vers `ghcr.io/lightmaster00/atelier:latest` (installable directement depuis l'URL du fichier).
- Image Docker publiée sur GHCR à chaque tag `v*` (workflow `.github/workflows/docker-publish.yml`) ; `docker-compose.yml` fourni en alternative.

## Sécurité réseau

L'API refuse toute connexion distante non chiffrée : le réseau local (localhost, IP privées, VPN Tailscale/WireGuard) passe en HTTP ; au-delà, il faut HTTPS. Pour exposer le service hors du réseau local, utilisez un reverse proxy en HTTPS (Nginx Proxy Manager, Traefik, Caddy) ou un VPN — jamais d'exposition Internet directe en clair.

## Principes fermes (rappel)

- L'appli ne supprime jamais un fichier de la bibliothèque ; aucun hachage dans `parts`.
- Toute correction manuelle est verrouillée et jamais écrasée par le robot.
- Aucun code de slicer repris ; export par téléchargement en un clic.