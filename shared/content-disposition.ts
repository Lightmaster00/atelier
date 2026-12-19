/**
 * Content-Disposition header for a download, safe for any file name.
 *
 * Node refuses a header holding characters outside Latin-1 (a file named
 * "日本.pdf" made the request fail with a 500), and a quote or a backslash
 * in the name would end the quoted value. The plain `filename` gets an ASCII
 * fallback; browsers use `filename*` (RFC 6266 / RFC 5987), which carries
 * the real name, UTF-8 and percent-encoded.
 */
export function contentDisposition(fileName: string, type: "attachment" | "inline" = "attachment"): string {
  const ascii = fileName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "") // é → e
    .replace(/[^\x20-\x7e]/g, "_") // anything else non-ASCII
    .replace(/["\\]/g, "_")
  const encoded = encodeURIComponent(fileName).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encoded}`
}
