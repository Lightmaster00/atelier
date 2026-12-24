import { reactive } from "vue"

/** Files dropped anywhere in the app: prepared, sent, then followed until the robot has filed them. */
export interface Staged { key: number; name: string; files: Array<{ path: string; file: File }>; kind: "folder" | "archive" | "files"; subfolders: number; split: boolean; meshes: number; size: number }
export interface Sending { key: number; name: string; size: number; sent: number; error: string; item: Staged; dropId: number | null }
export interface DropRow { id: number; name: string; status: "uploading" | "waiting" | "working" | "done" | "duplicate" | "failed"; note: string | null; model_id: number | null; model_name: string | null; license: string | null; creator: string | null; from_folder: number; cover: string | null; drawing: string | null; created_at: string }

const MESH = /\.(stl|obj|3mf|ply|amf|off|glb|gltf)$/i
const ARCHIVE = /\.(zip|rar|7z|tar|tgz|gz)$/i
const VOLUME = /\.(part0*([2-9]|1\d|[2-9]\d)\.rar|r\d\d|z\d\d|7z\.0*([2-9]|\d\d+))$/i

const state = reactive({ staged: [] as Staged[], sending: [] as Sending[], rows: [] as DropRow[], arrivals: false, license: "", creator: "", loaded: false })
let nextKey = 1
let pictures = 0
let running = false
let timer: ReturnType<typeof setTimeout> | undefined

type Loose = { path: string; file: File }
/** The browser gives folders as a tree to walk. */
async function walk(entry: any, prefix = ""): Promise<Loose[]> {
  if (entry.name.startsWith(".") || entry.name === "__MACOSX") return []
  if (entry.isFile) return [{ path: prefix + entry.name, file: await new Promise<File>((ok, no) => entry.file(ok, no)) }]
  const reader = entry.createReader(), out: Loose[] = []
  for (;;) {
    const batch: any[] = await new Promise((ok, no) => reader.readEntries(ok, no)) // a hundred at a time
    if (!batch.length) return out
    for (const e of batch) out.push(...await walk(e, `${prefix}${entry.name}/`))
  }
}

function item(name: string, files: Loose[], kind: Staged["kind"]): Staged {
  const inside = new Set(files.filter((f) => MESH.test(f.path) || ARCHIVE.test(f.path)).map((f) => f.path.split("/")).filter((p) => p.length > 2).map((p) => p[1]))
  return { key: nextKey++, name, files, kind, subfolders: inside.size, split: false, meshes: files.filter((f) => MESH.test(f.path) || ARCHIVE.test(f.path)).length, size: files.reduce((n, f) => n + f.file.size, 0) }
}
const bare = (name: string) => name.replace(/\.[^.]+$/, "")

/** “hulk_head.stl, hulk_body.stl” → “hulk”. */
function common(names: string[]): string {
  let start = names[0] ?? ""
  for (const n of names) while (!n.toLowerCase().startsWith(start.toLowerCase())) start = start.slice(0, -1)
  start = start.replace(/[\s_.-]*\d*$/, "")
  return start.length >= 3 ? start : bare(names[0] ?? "")
}

/** A folder or an archive is a model; files dropped together are the parts of one model. */
function stage(files: Loose[]) {
  const visible = files.filter((f) => !f.path.split("/").some((p) => p.startsWith(".")))
  const folders = new Map<string, Loose[]>(), loose: Loose[] = [], archives: Loose[] = [], volumes: Loose[] = []
  for (const f of visible) {
    const top = f.path.includes("/") ? f.path.split("/")[0]! : null
    if (top) folders.set(top, [...(folders.get(top) ?? []), f])
    else (VOLUME.test(f.path) ? volumes : ARCHIVE.test(f.path) ? archives : loose).push(f)
  }
  for (const [name, list] of folders) state.staged.push(item(name, list, "folder"))
  for (const a of archives) {
    const stem = bare(a.path).replace(/\.part0*1$/i, "")
    state.staged.push(item(stem, [a, ...volumes.filter((v) => v.path.startsWith(`${stem}.`))], "archive"))
  }
  if (loose.length) state.staged.push(item(common(loose.filter((f) => MESH.test(f.path)).map((f) => bare(f.path)).concat(loose.map((f) => bare(f.path))).slice(0, Math.max(1, loose.filter((f) => MESH.test(f.path)).length))), loose, "files"))
}

function put(url: string, file: File, progress: (sent: number) => void): Promise<void> {
  return new Promise((ok, no) => {
    const x = new XMLHttpRequest()
    x.open("PUT", url)
    x.setRequestHeader("content-type", "application/octet-stream")
    x.upload.onprogress = (e) => progress(e.loaded)
    x.onload = () => (x.status < 300 ? ok() : no(new Error(x.statusText || `HTTP ${x.status}`)))
    x.onerror = () => no(new Error("network"))
    x.send(file)
  })
}

export function useDrops() {
  const { refresh: refreshCounts } = useOverview()

  async function load() {
    const res = await $fetch<{ arrivals: boolean; drops: DropRow[] }>("/api/drops").catch(() => null)
    if (!res) return
    const working = (rows: DropRow[]) => rows.filter((r) => r.status === "waiting" || r.status === "working").length
    if (working(state.rows) !== working(res.drops)) refreshCounts()
    state.rows = res.drops
    state.arrivals = res.arrivals
    state.loaded = true
    clearTimeout(timer)
    if (working(res.drops)) { pictures = 20; timer = setTimeout(load, 2000) }
    // The robot draws the new models within a minute.
    else if (pictures-- > 0 && res.drops.some((r) => r.model_id && r.status === "done" && !r.cover && !r.drawing)) timer = setTimeout(load, 3000)
  }

  async function addTransfer(data: DataTransfer) {
    // Entries must be read before the first await: the browser empties the list.
    const entries = [...data.items].map((i) => (i as any).webkitGetAsEntry?.()).filter(Boolean)
    if (entries.length) stage((await Promise.all(entries.map((e) => walk(e)))).flat())
    else stage([...data.files].map((file) => ({ path: file.name, file })))
  }
  const addFiles = (list: FileList) => stage([...list].map((file) => ({ path: (file as any).webkitRelativePath || file.name, file })))
  const unstage = (key: number) => { state.staged = state.staged.filter((s) => s.key !== key) }
  /** Files dropped together that are in fact one model each. */
  function separate(s: Staged) {
    const meshes = s.files.filter((f) => MESH.test(f.path))
    const parts = meshes.map((m) => item(bare(m.path), [m, ...s.files.filter((f) => !MESH.test(f.path) && bare(f.path).toLowerCase() === bare(m.path).toLowerCase())], "files"))
    state.staged = state.staged.flatMap((x) => (x.key === s.key ? parts : [x]))
  }

  function send() {
    const { license, creator } = state
    for (const s of state.staged.filter((x) => x.meshes)) state.sending.push({ key: s.key, name: s.name, size: s.size, sent: 0, error: "", item: Object.assign(s, { license, creator }), dropId: null })
    state.staged = []
    state.license = state.creator = ""
    pump()
  }
  async function pump() {
    if (running) return
    running = true
    addEventListener("beforeunload", warn)
    try {
      for (let s; (s = state.sending.find((x) => !x.error));) await sendOne(s)
    } finally {
      running = false
      removeEventListener("beforeunload", warn)
    }
  }
  const warn = (e: BeforeUnloadEvent) => e.preventDefault()

  async function sendOne(s: Sending) {
    const it = s.item as Staged & { license: string; creator: string }
    try {
      const top = it.files[0]!.path.split("/")[0]!, original = it.kind === "folder" ? top : it.kind === "archive" ? bare(top).replace(/\.part0*1$/i, "") : null
      // A name typed by hand is kept as it is; the others are cleaned by the robot.
      const renamed = original === null ? it.files.every((f) => !bare(f.path).toLowerCase().startsWith(s.name.toLowerCase())) : s.name !== original
      const { id } = await $fetch<{ id: number }>("/api/drops", { method: "POST", body: { name: s.name, name_as: renamed ? s.name : undefined, license: it.license, creator: it.creator, split: it.split } })
      s.dropId = id
      const queue = [...it.files], sent = new Map<string, number>()
      const worker = async () => {
        for (let f; (f = queue.shift());) {
          const { path, file } = f
          await put(`/api/drops/${id}/file?path=${encodeURIComponent(path)}`, file, (n) => { sent.set(path, n); s.sent = [...sent.values()].reduce((a, b) => a + b, 0) })
          sent.set(path, file.size)
        }
      }
      await Promise.all([worker(), worker(), worker()])
      await $fetch(`/api/drops/${id}/done`, { method: "POST" })
      state.sending = state.sending.filter((x) => x.key !== s.key)
      await load()
    } catch (err: any) {
      s.error = err.data?.statusMessage ?? err.statusMessage ?? err.message ?? "?"
      if (s.dropId) $fetch(`/api/drops/${s.dropId}`, { method: "DELETE" }).catch(() => {})
      s.dropId = null
    }
  }
  function sendAgain(s: Sending) { s.error = ""; s.sent = 0; pump() }
  const giveUp = (s: Sending) => { state.sending = state.sending.filter((x) => x.key !== s.key) }

  return { state, load, addTransfer, addFiles, unstage, separate, send, sendAgain, giveUp }
}
