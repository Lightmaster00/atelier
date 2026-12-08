/**
 * Catalogue de modèles d'imprimantes — fichier de données ouvert aux
 * contributions (aucune donnée propre à un utilisateur). À l'ajout d'une
 * imprimante, on choisit son modèle dans la liste : volume, technologie et
 * slicer conseillé sont préremplis.
 *
 * Pour contribuer : ajouter une entrée avec les spécifications publiques
 * du constructeur (volume en mm), puis une PR.
 */

export interface CatalogPrinter {
  name: string
  technology: "fdm" | "resine"
  volume_x: number
  volume_y: number
  volume_z: number
  slicer: string
}

export const PRINTER_CATALOG: CatalogPrinter[] = [
  // Elegoo — FDM
  { name: "Elegoo Neptune 4 Max", technology: "fdm", volume_x: 420, volume_y: 420, volume_z: 480, slicer: "OrcaSlicer / Elegoo Slicer" },
  { name: "Elegoo Centauri Carbon", technology: "fdm", volume_x: 256, volume_y: 256, volume_z: 256, slicer: "Elegoo Slicer / OrcaSlicer" },
  // Elegoo — résine MSLA
  { name: "Elegoo Saturn 3 Ultra", technology: "resine", volume_x: 218.88, volume_y: 122.88, volume_z: 260, slicer: "Chitubox / Lychee" },
  { name: "Elegoo Saturn 4 Ultra", technology: "resine", volume_x: 218.88, volume_y: 122.88, volume_z: 220, slicer: "Chitubox / Voxeldance Tango" },
  // Prusa
  { name: "Prusa MK4", technology: "fdm", volume_x: 250, volume_y: 210, volume_z: 220, slicer: "PrusaSlicer" },
  { name: "Prusa Core One", technology: "fdm", volume_x: 250, volume_y: 230, volume_z: 270, slicer: "PrusaSlicer" },
  // Bambu Lab
  { name: "Bambu Lab X1 Carbon", technology: "fdm", volume_x: 256, volume_y: 256, volume_z: 256, slicer: "Bambu Studio / OrcaSlicer" },
  { name: "Bambu Lab P1S", technology: "fdm", volume_x: 256, volume_y: 256, volume_z: 256, slicer: "Bambu Studio / OrcaSlicer" },
  { name: "Bambu Lab A1 mini", technology: "fdm", volume_x: 180, volume_y: 180, volume_z: 180, slicer: "Bambu Studio / OrcaSlicer" },
  // Voron
  { name: "Voron 2.4 350mm", technology: "fdm", volume_x: 350, volume_y: 350, volume_z: 350, slicer: "OrcaSlicer / Klipper" },
]