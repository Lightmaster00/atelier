# Changelog

Toutes les évolutions notables de ce projet sont documentées dans ce fichier.

## Non publié

### Géométrie 3MF et OBJ
- Lecture serveur de la géométrie pour les maillages **OBJ** (faces en éventail, formats `v`, `v/v/t`, `v//t`) et **3MF** (`3D/3dmodel.model`, unités millimètre/pouce/mètre…) : dimensions, volume signé et « ça rentre » désormais disponibles pour ces formats, comme pour le STL.
- Visionneuse 3D client étendue aux fichiers OBJ (three.js `OBJLoader`) ; bouton « Voir 3D » affiché pour STL et OBJ.
- 5 nouveaux tests (parseurs OBJ/3MF + aiguille `parseMesh`) : 36 au total.

### Internationalisation FR/EN
- Interface entièrement traduisible : dictionnaires `app/i18n/fr.ts` et `app/i18n/en.ts`, composable maison `useI18n` (aucune dépendance externe).
- Sélecteur FR/EN dans la barre supérieure ; préférence persistée (localStorage) ; détection de la langue du navigateur au premier lancement (anglais → EN, sinon FR).
- Énumérations posées par le robot traduites à l'affichage : complétude, type de modèle, résultat d'impression, confiance du rangement, technologie (« ça rentre » inclus).

## 0.1.0 — 8 décembre 2026

Première version complète (V1a + V1b en socle).

### Robot de métadonnées
- Inventaire des dossiers de modèle (profondeur configurable, défaut 4), rescanning complet chaque nuit.
- Licence / personnage : `Info.nfo`, noms entre parenthèses, dictionnaire auto-construit, suggestion IA Ollama optionnelle (file « À vérifier » sous le seuil).
- Type (Miniature JDR, Buste, Chibi, Diorama, Déco, Pièce fonctionnelle, Figurine…), variantes reconnues (Supported, SFW/NSFW, échelles 1/4–1/24…).
- Complétude : référence `Info.nfo`, trous de séries numérotées, paires gauche/droite, archives à extraire.
- `.meta3d.json` par modèle = source de vérité ; corrections manuelles verrouillées ; réconciliation des orphelins (nettoyage sur demande explicite).
- Dossier d'arrivée surveillé : extraction zip, rangement automatique en confiance haute, file « À ranger » sinon ; doublons détectés par empreinte SHA-256 des fichiers entrants uniquement.

### Bibliothèque et interface
- Fiche par modèle : galerie, onglets de variantes, pièces avec dimensions et volume, visionneuse 3D STL (three.js), statut manuel (« vérifié complet », « imprimé avec succès »).
- Recherche multilingue FR/EN/JA (FTS5 trigramme + repli LIKE < 3 caractères), filtres par licence, créateur, type, complétude.
- Panneau Imprimer : « ça rentre » sur chaque imprimante (6 orientations), échelle maximale, estimation résine (volume × marge supports, temps ≈ ordre de grandeur) et FDM (poids par densité), coût et vérification de stock.
- Export slicer en un clic (fichier d'original ou .zip groupé, nom porteur de l'ID modèle) ; retour des G-code/.ctb par dossier surveillé ou glisser-déposer, rattachement automatique.

### Matières et imprimantes
- Fabricants, produits, bobines/bouteilles ; déduction à l'enregistrement d'une impression ; alerte « à sécher » ; QR codes par bobine.
- Import Spoolman : API (réimport sans doublon) ou fichier CSV/JSON déposé.
- Imprimantes et préréglages ; catalogue de modèles avec préremplissage.

### Historique
- Entrées complètes (pièces, imprimante, matière, estimation, coût, résultat, cause, notes, photo).

### Technique
- Un seul conteneur Docker : interface Nuxt + API Nitro + robot ; SQLite FTS5 trigramme ; OpenAPI 3.1 généré (`/_openapi.json`, 43 routes).
- Comptes administrateur/membres, sessions cookie, jetons par appareil ; connexion distante non chiffrée refusée.
- Installation guidée au premier lancement (page Démarrage).
- Suite de tests : 31 tests unitaires sur la géométrie STL, les règles du robot et les parseurs Spoolman (`npm test`).