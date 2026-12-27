import { closeSync, openSync, readSync, statSync } from "node:fs"
import { createHash } from "node:crypto"

/** Size, then the content: whole for small files, five samples for big ones. */
export function content(file: string): string {
  const size = statSync(file).size, fd = openSync(file, "r"), hash = createHash("sha1").update(String(size))
  try {
    const chunk = 256 * 1024, buffer = Buffer.allocUnsafe(Math.min(size, chunk * 6))
    if (size <= chunk * 6) hash.update(buffer.subarray(0, readSync(fd, buffer, 0, size, 0)))
    else for (let i = 0; i < 5; i++) hash.update(buffer.subarray(0, readSync(fd, buffer, 0, chunk, Math.floor(((size - chunk) * i) / 4))))
  } finally { closeSync(fd) }
  return hash.digest("hex")
}
