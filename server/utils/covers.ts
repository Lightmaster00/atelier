/** Small picture of a model or of one photo, made once and kept in appdata. `large`: for the model page. */
export const thumbUrl = (key: string | null, large = false) => (key ? `/api/thumb/${key}${large ? "-l" : ""}` : null)
export const drawingUrl = (render: string | null) => (render ? `/api/preview/${render}` : null)
