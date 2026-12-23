import path from "node:path"

/** Address of a picture kept in a model folder, from the library root. */
export const coverUrl = (dir: string, image: string | null) =>
  image ? `/api/file?path=${encodeURIComponent(path.relative(path.resolve(process.env.ATELIER_LIBRARY_PATH ?? ""), path.join(dir, image)))}` : null
export const drawingUrl = (render: string | null) => (render ? `/api/preview/${render}` : null)
export const FIRST_IMAGE = "(SELECT MIN(f.rel_path) FROM model_files f WHERE f.model_id = m.id AND f.is_image = 1)"
