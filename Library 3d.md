# Bibliothèque 3D — document de conception

Dec 8, 2026 · @Light

## Intention

Une application web auto-hébergée sur le NAS qui mène de « je cherche une pièce » à « elle est imprimée, et je sais comment je l'ai réussie », en s'appuyant sur les dossiers existants et sur des métadonnées remplies automatiquement.

Pourquoi : les outils essayés (Printstash, GyroidVault, Printventory) affichent des fichiers bruts au lieu d'ensembles, n'ont ni licence ni notion de modèle complet, et Printstash met des jours à indexer 217 000 fichiers. Light ne sait pas ce qu'il peut imprimer et ne peut pas chercher par licence (Pokémon, One Piece…).

Pour qui : les makers qui auto-hébergent leurs outils, avec une bibliothèque de modèles et plusieurs imprimantes. L'appli est publiée en open source, comme les applis Mac de Light. Light en est le premier utilisateur (quatre imprimantes : deux FDM, deux résine ; Mac et téléphone).

L'expérience doit être simple et claire : une fiche par modèle, des filtres lisibles, un bouton pour envoyer au slicer.

## Objectifs

**Version 1**, livrée en deux volets : **V1a « trouver et comprendre »** (robot, fiches, statuts, recherche) puis **V1b « imprimer »** (recettes, imprimantes, estimation, slicer, matières, historique). V1a suffit au premier usage réel ; chaque volet est utilisable seul.

1. **(V1a)** **Robot de métadonnées** : licence, personnage, créateur, type, échelle, variantes et complétude de chaque modèle ; tri automatique du dossier d'arrivée (façon Bookdrop).
2. **(V1a)** **Fiche par modèle** : rendus, pièces, variantes en onglets, instructions de montage (PDF, images du pack) mises en avant, provenance (où le modèle a été acquis, lien, mois du pack, licence d'usage perso / commercial), visionneuse 3D des pièces.
3. **(V1b)** **Recette de pièces par variante** : choisir « SFW, supportée, 1/6 » donne la liste exacte des fichiers à imprimer.
4. **(V1a)** **Statut manuel** « vérifié complet » ou « imprimé avec succès », qui prime sur la détection automatique.
5. **(V1a)** **Recherche et filtres** par licence, personnage, type, créateur, complétude, imprimante compatible, en français, anglais et japonais (Dracaufeu / Charizard / リザードン).
6. **(V1b)** **Imprimantes** : profils (volume, technologie, préréglages) et contrôle « ça rentre sur quelle machine, à quelle échelle max ».
7. **(V1b)** **Estimation** temps, matière et coût avant d'imprimer.
8. **(V1b)** **Export vers le slicer** de l'utilisateur (téléchargement en un clic), puis **retour du fichier découpé** dans l'appli, rattaché au modèle.
9. **(V1b)** **Matières** : filament et résine gérés nativement (fabricants, produits, bobines, bouteilles), séchage du filament, alerte « pas assez de matière ».
10. **(V1b)** **Historique d'impression** avec photo, réglages, notes et résultat.

**Version 2**

- **Parc de machines** : tableau de bord en direct des 4 imprimantes, caméras, envoi et lancement à distance, file d'attente globale avec affectation à la bonne machine.
- **Historique automatique** : durée réelle, matière consommée, photo de fin prise par la caméra.
- **Entretien** : compteurs par machine, rappels, journal d'interventions, stock de pièces de rechange.
- **Coût complet** de chaque impression (matière, électricité, usure, consommables) et statistiques.
- **Résine** : réglages validés par couple résine × imprimante, minuteries de lavage et de cuisson.
- **Notifications** : fin, échec, stock bas, entretien dû.

**Version 3**

- Import depuis Internet (Printables, MakerWorld, Thingiverse…), détection des doublons.
- Plan de couleurs / matières par pièce, suivi de finition des figurines (imprimé → poncé → apprêté → peint).
- Listes perso (à imprimer, favoris), recherche en langage naturel.

**Non-objectifs**

- Remplacer le slicer : le slicer sert **uniquement** à préparer les pièces (orientation, supports, découpage). Tout le reste (bibliothèque, matières, machines, file, historique, entretien, coûts) vit dans l'appli.
- Partage public de modèles, marketplace, service hébergé dans le cloud.
- Surveiller les disparitions de fichiers sur le NAS.

**Anti-objectifs** (échec même si ça marche)

- Afficher 217 000 fichiers un par un, ou mettre des heures à indexer.
- Déplacer, renommer ou supprimer des fichiers de la bibliothèque sans demande explicite (seul le dossier d'arrivée est traité automatiquement).
- Une interface aussi chargée que Printstash.

## Contraintes

**Bibliothèque existante.** `/mnt/user/medias/library/print/parts` sur Unraid, rangée en Catégorie / Créateur / Collection / Modèle : 5 644 dossiers de modèles, environ 247 000 fichiers, environ 7,5 To. Elle est déjà indexée par GyroidVault et Printstash : l'appli cohabite avec eux et ne réorganise rien.

**Unité de travail = le dossier de modèle (profondeur 4).** Ses sous-dossiers sont des variantes ou des parties (Supported, 1-12 Scale, SFW, Ex Parts…), pas des modèles séparés.

**Données de référence partielles.** 146 modèles ont un `Info.nfo` (personnage, série, liste des pièces d'origine). 134 d'entre eux ont moins de pièces que la liste : la complétude n'est prouvable que là où une référence existe.

**NAS.** Xeon E5-2695 v4 (18 cœurs / 36 threads), 64 Go RAM, GTX 980. CPU et RAM largement suffisants pour le scan (< 15 min, limité par les disques) et l'OrcaSlicer CLI en conteneur optionnel (lent par pièce mais parallélisable sur 36 threads). La GTX 980 (4 Go, Maxwell) est marginal pour Ollama : petits modèles uniquement (≈ 3–4 B quantizé), sinon repli sur inférence CPU ; à tester avant de compter dessus.

**Réseau.** Accès local (192.168.40.x). Le partage SMB vu depuis le Mac décroche souvent et bloque sur certains noms japonais : l'appli lit les fichiers directement sur le NAS, jamais via le Mac.

**Imprimantes.**

| Imprimante | Technologie | Volume (mm) | Logiciel |
| --- | --- | --- | --- |
| Elegoo Neptune 4 Max | FDM | 420 × 420 × 480 | Klipper (OpenNept4une) |
| Elegoo Centauri Carbon | FDM | 256 × 256 × 256 | firmware Elegoo |
| Elegoo Saturn 3 Ultra | résine MSLA | 218,88 × 122,88 × 260 | Chitubox / Lychee |
| Elegoo Saturn 4 Ultra | résine MSLA | 218,88 × 122,88 × 220 ([Elegoo](https://us.elegoo.com/pages/elegoo-saturn-4-ultra)) | Chitubox / Voxeldance Tango |

**Matériaux.** Aucun outil externe : le suivi du filament et de la résine est recréé dans l'appli. Une base Spoolman existante s'importe en quelques clics.

**Slicers.** OrcaSlicer / Elegoo Slicer pour le FDM, Chitubox / Lychee / Voxeldance pour la résine, tous installés sur le Mac. Une page web ne peut pas lancer une appli locale, sauf via un lien spécial que le slicer déclare — or peu de slicers le déclarent réellement (voir « Envoi au slicer »).

## Approches

Choix de Light : **une appli web sur le NAS**, accessible depuis le Mac et le téléphone.

| Approche | Pour | Contre |
| --- | --- | --- |
| **A. Appli web sur le NAS (retenue)** | Toujours allumée, accessible partout, lit les fichiers sur place, robot et interface au même endroit | Ne peut pas ouvrir un slicer local seule : lien spécial ou téléchargement |
| B. Appli Mac native (Swift) | Ouvre n'importe quel slicer sans friction | Mac seulement, dépend du partage SMB instable, robot à héberger ailleurs quand même |
| C. Serveur NAS + compagnon Mac | Slicer sans friction et accès partout | Deux logiciels à maintenir |

C reste une évolution possible : si le bouton slicer côté résine s'avère pénible, un petit compagnon Mac pourra s'ajouter plus tard sans changer le serveur.

## Conception

Un seul conteneur Docker sur Unraid porte le robot, la base, l'API et l'interface. Il lit la bibliothèque sur place, gère les matières, parle aux imprimantes, et ne passe jamais par le Mac.

&#91;embedded content: architecture · un conteneur, trois services voisins]

Le robot lit la bibliothèque et le dossier d'arrivée ; l'interface s'ouvre dans le navigateur, qui passe la pièce au slicer du Mac (téléchargement en un clic, ou lien spécial si le slicer en déclare un).

### Robot de métadonnées

- **Inventaire** : liste les dossiers de profondeur 4 (un modèle chacun), puis les fichiers de chaque modèle. Un passage complet vise moins de 15 minutes ; entre deux passages, seuls les dossiers modifiés sont relus — mais la date d'un dossier ne change pas quand un fichier bouge dans un sous-dossier de variante, donc **un passage complet est refait chaque nuit** en plus du rattachement incrémental. Aucun hachage dans la bibliothèque : seuls les fichiers entrants (dossier d'arrivée, imports) sont hashés, pour détecter les doublons sans toucher aux 7,5 To existants.
- **Licence et personnage**, dans cet ordre de confiance :
  1. champs `Series` / `Character` d'un `Info.nfo` ;
  2. texte entre parenthèses dans le nom du dossier, « Nami (One Piece) » ;
  3. dictionnaire de licences et d'alias — **construit par le robot lui-même** : il agrège les paires « alias → licence » observées dans les `Info.nfo` et les noms de dossiers entre parenthèses (ex. « JJK » → Jujutsu Kaisen), puis enrichit ce dictionnaire au fil des corrections manuelles, qui sont verrouillées ;
  4. en dernier recours, un modèle d'IA local (Ollama) qui propose une licence avec un score ; sous le seuil, le modèle part dans une file « À vérifier ». Le seuil se règle sur un échantillon réel annoté à la main.
- **Créateur** = dossier de niveau 2 ; « Unknown Creator » s'affiche « Inconnu ».
- **Type** : Miniature JDR, Buste, Chibi, Diorama, Figurine, Tableau 3D, Déco, Pièce fonctionnelle, d'après la catégorie et des mots-clés.
- **Variantes** : les sous-dossiers et noms reconnus (Supported, Presupported, Unsupported, SFW, NSFW, Split, Uncut, échelles 1/4 à 1/24) deviennent des onglets de variante.
- **Complétude** :
  - *Complet* ou *Incomplet (x / y)* quand une liste de référence existe (`Info.nfo`) ;
  - *Probablement incomplet* quand une série numérotée a un trou (arm1 sans arm2, part\_1 à part\_5 sans part\_3) ou une paire gauche / droite est bancale — indication assumée comme fautive parfois, la correction manuelle prime ;
  - *Archive à extraire* si le dossier ne contient que des .zip / .rar / .7z ;
  - *Vide* sans fichier 3D ; sinon *Non vérifié*.
- **Corrections manuelles** : toute valeur modifiée à la main est verrouillée et jamais écrasée par le robot.
- **Stockage** : un fichier caché `.meta3d.json` dans chaque dossier de modèle est la source de vérité (il suit le dossier s'il est déplacé) ; la base SQLite n'est qu'un index reconstructible à partir de ces fichiers. **Avant généralisation, le comportement est validé sur dix dossiers : GyroidVault et Printstash doivent ignorer les fichiers cachés — point critique, premier test du projet.** Une passe de réconciliation repère les `.meta3d.json` orphelins (dossier déplacé ou supprimé à la main) et propose leur nettoyage ; jamais automatique.

### Dossier d'arrivée

Un dossier `print/arrivee` surveillé. On y dépose un .zip ou un dossier ; le robot extrait, classe, propose la destination Catégorie / Créateur / Collection / Modèle et un nom propre. Confiance haute : rangement automatique. Sinon : file « À ranger » avec la proposition préremplie, un clic pour valider. Jamais d'écrasement : un dossier de même nom reçoit un suffixe. Les doublons sont détectés par empreinte des fichiers entrants (hash calculé à l'import uniquement) et signalés « doublon possible ».

### Écrans

- **Bibliothèque** : barre de recherche, puces de licences, filtres (type, créateur, complétude, imprimante compatible, NSFW masqué par défaut), grille de cartes avec vignette, nom, licence et pastille de statut.
- **Fiche modèle** : galerie, licence / personnage / créateur modifiables, onglets de variantes, liste des pièces cochables avec dimensions, visionneuse 3D, bloc « Imprimer », historique d'impression du modèle.
- **Imprimer** (panneau sur la fiche) : choix des pièces, de l'imprimante, du préréglage et de la matière → estimation, vérification de stock, bouton slicer.
- **Matériaux** : onglet Filament (bobines Spoolman) et onglet Résine (bouteilles).
- **Historique** : toutes les impressions, filtrables.
- **À vérifier / À ranger** : les deux files du robot.
- **Réglages** : imprimantes, préréglages, slicers, prix du kWh, chemins, notifications.

En V2 s'ajoutent **Parc** (tableau de bord des machines et file d'attente), **Entretien** et **Statistiques**.

Interface utilisable sur téléphone (cartes en une colonne, panneau Imprimer en plein écran).

### Vignettes

Priorité aux images fournies dans le pack (png / jpg / webp, dossiers « Renders »). Sinon, placeholder discret en V1 : la fiche offre une visionneuse 3D côté client (TresJS), qui suffit pour juger la pièce. Le rendu serveur d'une vue du plus gros STL — rasteriseur headless dans le conteneur, pièce à part souvent sous-estimée — est repoussé après la V1 et optionnel ; il serait mis en cache dans appdata. Les vignettes ne sont jamais écrites dans la bibliothèque.

### Imprimantes et « ça rentre »

Chaque imprimante a : nom, technologie (FDM / résine), volume X × Y × Z, slicer associé, préréglages (nom + réglages clés : hauteur de couche, supports, remplissage ou temps d'exposition). La boîte englobante de chaque pièce est calculée une fois et stockée. L'appli indique pour chaque imprimante : rentre / rentre en tournant / ne rentre pas, et l'échelle maximale.

### Estimation

- **FDM** : OrcaSlicer en ligne de commande dans un conteneur optionnel que l'utilisateur installe à part, avec les profils imprimante et préréglage exportés d'Orca, renvoie temps et grammes. Coût = grammes × prix au kilo de la bobine choisie. Sans ce conteneur : estimation réduite au volume et au poids.
- **Résine** : volume du maillage en ml × (1 + marge supports réglable, 20 % par défaut) ; temps ≈ hauteur / hauteur de couche × temps par couche du préréglage — **ordre de grandeur affiché « ~ »**, car les remontées (lifts), qui dominent le temps réel sur MSLA, ne sont pas modélisées. Coût = ml × prix au ml de la bouteille.
- Les résultats sont mis en cache par (pièces, imprimante, préréglage).

### Envoi au slicer

- **Principe** : l'appli n'intègre pas de slicer. Elle exporte les pièces vers le slicer installé sur l'ordinateur de l'utilisateur.
- **Slicer par imprimante** : chaque imprimante a son slicer par défaut, modifiable dans les Réglages. Filament : OrcaSlicer, Bambu Studio, Elegoo Slicer, PrusaSlicer. Résine : Lychee, Chitubox, Voxeldance Tango.
- **Chemin nominal — téléchargement en un clic** : 3MF pour le filament, .zip de la variante choisie pour la résine, à ouvrir dans le slicer. C'est le chemin fiable pour **tous** les slicers, y compris Bambu Studio ; il est construit en premier. Le préréglage choisi dans l'appli est rappelé à côté du bouton (nom du profil à sélectionner dans le slicer).
- **Bonus — ouverture directe**, seulement si le slicer déclare un lien spécial d'import par URL : PrusaSlicer oui ; OrcaSlicer n'a pas de schéma d'URL stable documenté ; Bambu Studio passe par son propre protocole. L'appli prépare alors le fichier, le sert par une URL temporaire joignable depuis le Mac, et ouvre le lien. Traité comme un plus par slicer, jamais comme le chemin principal.
- **Mis de côté** : aucun slicer intégré n'est prévu, et aucun code de slicer n'est repris.

### Formats

L'appli accepte le plus de formats possible et exporte par défaut le fichier d'origine, sans conversion ; elle ne convertit que si le slicer choisi ne lit pas le format.

| Famille | Formats reconnus | Dans l'appli |
| --- | --- | --- |
| Maillages | STL (binaire et ASCII), 3MF, OBJ (+ MTL), PLY, AMF, OFF, GLB / glTF | Visionneuse 3D, dimensions, volume, « ça rentre », export |
| CAO | STEP / STP, IGES | Converti en maillage pour l'aperçu et les mesures ; export d'origine pour les slicers qui l'ouvrent |
| Projets de slicer | 3MF projet (Orca, Bambu, Prusa), .lys (Lychee), .chitubox | Reconnus et rangés, export d'origine ; aperçu si le fichier contient un maillage lisible |
| Fichiers découpés | G-code, .bgcode, .gcode.3mf, .ctb, .goo, .pwmx | Rattachés au modèle comme « prêt à imprimer », avec temps et matière lus dans l'en-tête quand il les donne |
| Sources | .blend, .ztl, .fbx | Conservés et listés, pas d'aperçu en V1 |
| Archives | .zip, .rar, .7z | Extraites dans le dossier d'arrivée ; signalées « à extraire » dans la bibliothèque |
| Images | PNG, JPG, WebP, GIF | Vignettes et galerie de la fiche |

**Export** : un seul fichier part tel quel ; plusieurs pièces partent groupées dans un 3MF (si le slicer le lit) ou un .zip. Conversion automatique vers STL ou 3MF quand le slicer ne lit pas l'original (par exemple STEP vers un slicer résine).

### Matériaux

Gestion des matières entièrement dans l'appli, sans Spoolman : même modèle que Spoolman pour le filament, étendu à la résine.

- **Fabricants** : nom, poids à vide habituel d'une bobine, site.
- **Produits** : fabricant, technologie (filament / résine), matière (PLA, PETG, ABS, TPU… ; standard, water-washable, ABS-like…), couleur (nom + code couleur), prix de référence ; pour le filament diamètre, densité, poids net, températures conseillées ; pour la résine volume net et temps d'exposition conseillé.
- **Stock** (une bobine ou une bouteille physique) : produit, quantité restante (g pour le filament, ml pour la résine), prix payé, date d'achat et d'ouverture, emplacement (étagère, boîte sèche, dans l'imprimante), lot, archivée quand vide.
- **Mise à jour du restant** : déduction à l'enregistrement d'une impression ; correction par pesée (poids total − tare = restant).
- **Étiquettes** : code QR par bobine ou bouteille, imprimable ; scanné au téléphone, il ouvre sa fiche.
- **Avant l'envoi au slicer** : avertissement si le stock choisi ne suffit pas pour l'estimation.
- **V2** : déduction automatique d'après l'imprimante (Klipper / protocole Elegoo), alertes de stock bas.

* **Séchage du filament** : date du dernier séchage et durée conseillée par matière ; une bobine ouverte depuis trop longtemps est signalée « à sécher ».
* **Résine (V2)** : réglages validés par couple résine × imprimante (exposition, couches de base, vitesse) en fiche de référence à recopier dans le slicer ; minuteries de lavage et de cuisson lancées depuis l'historique.

### Import Spoolman (V1)

Passer de Spoolman à l'appli en quelques clics, sans ressaisie :

1. **Connexion** : on colle l'adresse de l'instance Spoolman ; l'appli lit son API (fabricants, filaments, bobines, emplacements, champs personnalisés). Sans instance accessible, on dépose son export CSV ou JSON.
2. **Aperçu** : nombre d'éléments par type, doublons détectés avec le stock déjà présent, champs personnalisés à associer à des champs de l'appli (ou conservés tels quels).
3. **Import** en un clic : poids restants, prix, dates, emplacements, bobines archivées et historique d'utilisation quand Spoolman le fournit ; l'identifiant Spoolman est gardé sur chaque bobine.
4. **Réimport sans doublon** : relancer l'import met à jour ce qui a changé, pour une période de transition où les deux tournent.

**API compatible Spoolman (V2)** : l'appli répond aux mêmes adresses que Spoolman pour les bobines et leur consommation. Moonraker, OrcaSlicer et les autres outils déjà branchés sur Spoolman continuent de fonctionner en pointant simplement vers l'appli.

### Historique d'impression

Une entrée = modèle, variante, pièces, fichier découpé, imprimante, préréglage, matière (bobine ou bouteille), quantité consommée, durée, coût, résultat (réussi / raté / à refaire, avec la cause : décollement, supports, couche décalée, buse bouchée…), photo, notes. En V1 elle se crée depuis la fiche (« J'ai imprimé ça ») en reprenant l'estimation ; en V2 elle se remplit toute seule à la fin de l'impression. La dernière recette réussie est proposée par défaut la fois suivante.

### Retour du fichier découpé

Le slicer prépare, l'appli reprend la main :

- **Chemin nominal — dossier surveillé** `print/decoupes`, pour tous les slicers (résine .ctb / .goo comme FDM), et dépôt par glisser-déposer dans le navigateur aussi. C'est le chemin qui marche partout, construit en premier.
- **Envoi depuis le slicer (bonus FDM)** : l'appli se présente comme une « imprimante réseau » compatible OctoPrint ; OrcaSlicer et PrusaSlicer peuvent alors déposer le G-code directement via leur bouton « Envoyer à l'imprimante ». Bambu Studio n'enverra jamais son fichier vers un endpoint tiers (il passe par MQTT / FTP avec authentification Bambu) : pour lui, le dossier surveillé ou le glisser-déposer.
- **Rattachement automatique au modèle** : le fichier exporté par l'appli porte l'identifiant du modèle dans son nom ; le fichier découpé qui revient est rangé sur la bonne fiche, onglet « Prêt à imprimer », avec temps et matière lus dans son en-tête.

### Parc de machines (V2)

- **Tableau de bord** : une carte par imprimante : état (libre, en cours, en pause, erreur, hors ligne), pièce en cours, progression, temps restant, températures, matière chargée, image de la caméra (Centauri Carbon, Saturn 4 Ultra ; Neptune si une caméra est ajoutée).
- **Connexion** : par un connecteur par famille d'imprimantes (tableau ci-dessous) ; Moonraker pour la Neptune 4 Max, SDCP pour la Centauri Carbon et les Saturn.
- **Commande à distance** : envoyer le fichier, lancer, mettre en pause, reprendre, annuler.
- **File d'attente globale** : chaque travail = fichier découpé + matière voulue ; l'appli ne propose que les machines compatibles (technologie, volume, matière chargée) et lance le suivant quand une machine se libère et qu'on a confirmé que le plateau est vide.
- **Matière chargée** : chaque machine sait quelle bobine ou bouteille elle contient ; la consommation réelle est déduite automatiquement à la fin.
- **Historique automatique** : début, fin, durée réelle, matière réelle, photo de fin prise par la caméra ; il ne reste qu'à noter le résultat.

### Connecteurs d'imprimantes (V2)

Chaque marque parle un protocole différent : l'appli a une couche de connecteurs avec une interface commune (état, envoi de fichier, lancer / pause / annuler, caméra, matière chargée, compteurs). Chaque connecteur déclare ce qu'il sait faire, et l'interface n'affiche que les actions disponibles.

| Famille | Machines couvertes | Protocole | Priorité |
| --- | --- | --- | --- |
| Klipper | Neptune 4, Voron, Qidi, Sovol, Creality K1 / K2 avec Klipper ouvert, la plupart des machines Klipper | Moonraker (HTTP + WebSocket) | 1 |
| Elegoo | Centauri Carbon, Saturn 3 / 4 Ultra, Mars 5 Ultra, autres machines SDCP | SDCP (WebSocket local) | 1 |
| OctoPrint | Toute machine Marlin pilotée par OctoPrint | API REST OctoPrint | 2 |
| Prusa | MK4, Core One, XL, Mini | PrusaLink (API locale) | 2 |
| Bambu Lab | X1, P1, A1, H2D | MQTT local + FTPS, en mode LAN / développeur | 2 |
| Creality | K1, K2, Hi, Ender 3 V3 | WebSocket local de Creality Print | 3 |
| Flashforge | Adventurer 5M, AD5X | API HTTP locale | 3 |
| Anycubic | Kobra 3, Photon Mono M7 | MQTT local quand disponible, sinon suivi manuel | 3 |
| Sans connexion | Toute autre machine | Aucun : clé USB, début et fin saisis à la main | 1 |

- **Systèmes multi-matière** reconnus quand le protocole les expose : AMS (Bambu), CFS (Creality), MMU (Prusa), ACE (Anycubic), CANVAS (Elegoo). Chaque emplacement est relié à une bobine du stock.
- **Écosystèmes fermés** : Bambu Lab, Creality et Anycubic restreignent l'accès tiers et le changent avec leurs mises à jour. Ces connecteurs passent par le mode réseau local et peuvent casser après une mise à jour du firmware ; l'appli retombe alors sur le suivi manuel.
- **Connecteurs ajoutables** : un connecteur = un module avec l'interface commune, pour ajouter une marque sans toucher au reste.
- **Catalogue de modèles** : à l'ajout d'une imprimante, on choisit son modèle dans une liste ; volume, technologie, connecteur et slicer conseillé sont préremplis.

### Entretien (V2)

- **Compteurs par machine** : heures d'impression, nombre d'impressions, mètres de filament ; pour la résine, couches exposées par écran LCD, ml passés sur chaque film FEP, heures du bac.
- **Tâches planifiées** sur seuil ou sur date : graissage des axes, changement de buse, nettoyage du plateau, remplacement du FEP, contrôle de l'écran LCD, changement des filtres à charbon.
- **Journal d'interventions** : date, opération, pièce changée, notes, photo.
- **Pièces de rechange** en stock (buses, FEP, écrans, plateaux, courroies) décomptées à chaque intervention.
- **Calibrations** notées par machine (pression d'avance, débit, exposition) avec leur date.

### Coûts et statistiques (V2)

- **Coût d'une impression** = matière (prix réel de la bobine ou bouteille) + électricité (puissance moyenne de la machine × durée × prix du kWh) + usure (coût horaire réglable par machine) + consommables (alcool isopropylique, FEP, au prorata).
- **Statistiques** : taux de réussite par machine, matière et type de pièce ; heures d'utilisation ; consommation et dépenses par mois ; coût cumulé par modèle.

### Notifications (V2)

Fin ou échec d'impression, file vide, stock bas, entretien dû, séchage à refaire : dans l'appli, et en notification sur le téléphone via ntfy (auto-hébergeable sur Unraid).

### Publication open source

- **Aucune donnée propre à Light dans le code** : chemins, imprimantes, structure de bibliothèque et dictionnaires sont des réglages ou des fichiers de données.
- **Structure de bibliothèque configurable** : l'appli propose de détecter l'organisation existante (par exemple Catégorie / Créateur / Collection / Modèle) ou de la définir ; « un dossier = un modèle » reste la règle, à la profondeur choisie.
- **Installation guidée** au premier lancement : compte administrateur, dossiers, langue, première imprimante, import Spoolman facultatif.
- **Comptes** : administrateur et membres ; les membres consultent, impriment et enregistrent ; l'administrateur gère machines, réglages et rangements.
- **Langues** : français et anglais au lancement, traductions ajoutables par fichiers.
- **Dictionnaire de licences** en fichier de données, généré et enrichi par le robot, ouvert aux contributions.
- **Distribution** : image Docker publique, modèle Unraid (Community Apps), fichier docker-compose, documentation d'installation et de contribution.

**API dès la V1** : toute l'interface web passe par une API REST documentée (OpenAPI), avec jetons d'accès par utilisateur et par appareil. L'appli mobile et les outils tiers s'y brancheront plus tard sans changer le serveur. Pour y accéder hors de chez soi, l'utilisateur expose le service lui-même : reverse proxy en HTTPS (Nginx Proxy Manager, Traefik, Caddy) ou VPN (Tailscale, WireGuard). La documentation d'installation décrit les deux, et l'API refuse toute connexion distante non chiffrée.

## Monétisation (plus tard)

Modèle « open core » : le serveur communautaire est gratuit et complet pour les particuliers ; deux offres payantes s'ajoutent, l'appli mobile et l'édition Pro pour ceux qui vendent des impressions.

| Offre | Contenu | Mode |
| --- | --- | --- |
| Serveur communautaire | Bibliothèque, matières, parc, historique, entretien, sans limite de machines | Gratuit, AGPL-3.0 |
| Appli mobile (iOS, Android) | Se connecte à l'API du serveur auto-hébergé, que l'utilisateur expose lui-même : parc en direct, notifications, scan des QR de bobines, photo vers l'historique | Payante ; développée plus tard, une fois la communauté assez grande et les comptes App Store / Play Store ouverts |
| Édition Pro | Gestion des commandes clients, plusieurs ateliers, connexion avec le compte de l'entreprise, statistiques de production, support | Abonnement annuel, clé vérifiée hors ligne |
| Dons | GitHub Sponsors, Ko-fi | Dès la sortie |

Aucune limite artificielle dans le serveur communautaire (machines, modèles, utilisateurs). L'édition Pro n'ajoute que des fonctions qui n'existent pas dans la version gratuite.

**Édition Pro : contenu**

- **Commandes clients** : fiche client, devis calculé à partir du coût réel (matière, temps machine, électricité, usure, main-d'œuvre, marge), conversion du devis en commande, impressions de la commande envoyées dans la file, suivi de l'avancement, livraison.
- **Factures** : générées depuis la commande au format Factur-X (PDF + données structurées), numérotation continue, mentions obligatoires. L'appli ne devient pas elle-même plateforme de transmission : envoi par une plateforme agréée (connecteur) ou export vers le logiciel comptable.
- **Plusieurs ateliers** sur une même installation, chacun avec ses machines, stocks et membres.
- **Connexion avec le compte de l'entreprise** (SSO : Google Workspace, Microsoft, OIDC).
- **Statistiques de production** : chiffre d'affaires, marge par commande et par machine, délais, taux de rebut.
- **Support** par e-mail et aide à l'installation.

**Contrainte légale (France)** : la réception des factures électroniques est obligatoire pour toutes les entreprises depuis le 1er septembre 2026 ; l'émission le devient le 1er septembre 2027 pour les PME, TPE et micro-entreprises. Le module Factures doit être conforme avant cette date ou se limiter à l'export vers un outil conforme.

**Règles**

- Ne jamais rendre payant ce qui a déjà été gratuit.
- **Licence du serveur : AGPL-3.0**, avec un accord de contribution (CLA) dès la première contribution externe, pour garder la liberté d'évoluer le modèle plus tard.
- **Aucun code d'OrcaSlicer ni d'autre slicer n'est repris** dans l'appli. Un slicer intégré n'est pas prévu ; s'il revient un jour, ce sera avec un moteur écrit from scratch.

## Choix techniques

Ces choix sont des propositions de Claude, pas des décisions de Light. Chacun peut être changé.

| Sujet | Proposition | Raison |
| --- | --- | --- |
| Langage | TypeScript partout | Le classement (dictionnaire, règles) existe déjà en JavaScript ; une seule langue serveur et interface |
| Application | Nuxt (Vue 3, serveur Nitro) + un processus « robot » séparé dans le même conteneur ; TresJS pour la visionneuse 3D | Choix de Light ; interface et serveur dans un seul projet, bon outillage 3D côté Vue |
| Base | SQLite (better-sqlite3) + recherche plein texte FTS5 avec **tokenizer trigramme** (SQLite ≥ 3.34, déjà embarqué par better-sqlite3), dans appdata | Zéro service à administrer ; le tokenizer trigramme est indispensable pour le japonais et les CJK — `unicode61` ne les segmente pas — et permet « Dracaufeu = Charizard = リザードン » via la table d'alias |
| Métadonnées | `.meta3d.json` caché par modèle = source de vérité ; base reconstructible | Portable, survit à une réinstallation, suit les déplacements ; validé sur dix dossiers avant généralisation (voir Robot) |
| Doublons | Hash des fichiers **entrants uniquement** (arrivée, imports web), jamais de la bibliothèque existante | Détecter les doublons sans hasher 7,5 To ni contredire l'anti-objectif « aucun hachage dans parts » |
| Montages Docker | `parts` et `arrivee` en lecture-écriture, appdata pour la base et les vignettes | L'appli n'écrit dans `parts` que le `.meta3d.json` et les rangements validés |
| Calcul géométrique | Lecture STL / 3MF / OBJ côté serveur (bounding box, volume) | Nécessaire pour « ça rentre » et l'estimation résine |
| Estimation FDM | OrcaSlicer CLI non modifié, dans un conteneur optionnel que l'utilisateur installe à part ; sans lui, estimation réduite au volume et au poids | Aucun code d'Orca dans l'appli ; image principale légère |
| Vignettes | Images du pack d'abord ; sinon placeholder + visionneuse TresJS côté client ; rendu serveur plus tard, optionnel | Le rasteriseur headless est une pièce à part, sous-estimée ; la visionneuse client suffit en V1 |
| IA de secours | Ollama optionnel, adresse réglable ; désactivable ; seuil « À vérifier » calé sur un échantillon annoté | Light a déjà Ollama ; l'appli marche sans |
| Accès | Comptes utilisateurs (administrateur, membres), réseau local par défaut | Projet public : plusieurs personnes par installation ; pas d'exposition Internet par défaut |
| Déploiement | Modèle Unraid (PUID 99 / PGID 100) | Cohérent avec ses autres conteneurs |

## Laissé au développeur et questions ouvertes

**À vérifier pendant le développement**

- **Critique, premier test** : que GyroidVault et Printstash ignorent bien les fichiers cachés `.meta3d.json` — à valider sur dix dossiers avant d'écrire le moindre JSON dans la bibliothèque.
- Pour chaque slicer (OrcaSlicer, Bambu Studio, Elegoo Slicer, PrusaSlicer, Lychee, Chitubox, Voxeldance) : existe-t-il un lien spécial d'import par URL, et sous quel nom ? État connu au 8 décembre 2026 : PrusaSlicer oui ; OrcaSlicer pas de schéma stable documenté ; Bambu Studio passe par son propre protocole. Le téléchargement en un clic reste le chemin nominal dans tous les cas.
- Si un 3MF « projet » d'OrcaSlicer peut embarquer le préréglage d'impression : sinon, le préréglage se choisit à la main dans le slicer.
- Que l'endpoint « imprimante réseau OctoPrint » accepte bien les dépôts d'OrcaSlicer et PrusaSlicer en conditions réelles (Bambu Studio est exclu par conception).
- Le protocole réseau Elegoo (Centauri Carbon, Saturn 3 / 4 Ultra) pour l'envoi direct en V2.

**Règles fermes pour le développeur**

- L'appli ne supprime jamais un fichier de la bibliothèque. Un rangement depuis le dossier d'arrivée est un déplacement vérifié (taille identique avant de retirer la source).
- Nommage des dossiers rangés : même convention que l'existant, Catégorie / Créateur / Collection (ou Uncategorized) / « Personnage (Licence) ».
- Le dictionnaire de licences et les règles de type n'existent pas au départ : le robot les construit automatiquement (agrégation des `Info.nfo` et des noms de dossiers), puis l'interface permet de les enrichir. Les 146 modèles avec `Info.nfo` servent de jeu de test de référence.

**Questions pour Light**

- [ ] Découpage V1a / V1b proposé (trouver et comprendre, puis imprimer) : validé ?
- [ ] Ordre des versions : bibliothèque en V1 et parc en V2, ou parc dès la V1.
- [x] Nom de l'application : **Atelier** (décidé le 8 décembre 2026).
- [ ] Que deviennent GyroidVault, Printstash et Printventory une fois l'appli en service ?
- [x] Matériel du NAS : répondu — voir Contraintes (scan OK, Orca CLI OK, GTX 980 marginal pour Ollama).
- [ ] Quel modèle Ollama tourne déjà chez toi ? Le seuil « À vérifier » se cale sur un échantillon réel ; avec la GTX 980, viser petit (3–4 B) ou CPU.

**Hors périmètre** : retrouver les pièces manquantes (134 modèles incomplets) et l'origine des suppressions sur le NAS. Sujet séparé ; l'appli se contente de les signaler.