import { getDb } from "~~/shared/db"
import type { Scored } from "~~/shared/identify"
import { applyIdentity, forgetKnowledge } from "../../../../robot/identify"

/** Files a model with the confirmed names. `candidate`: the page it was recognized on, among those found by the robot. */
export default defineEventHandler(async (event) => {
  const id = Number(getRouterParam(event, "id"))
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  const text = (key: string) => (typeof body[key] === "string" ? (body[key] as string).trim().slice(0, 200) : "")
  const filing = { name: text("name"), creator: text("creator"), license: text("license"), collection: text("collection") || "Uncategorized" }
  if (!filing.name) throw createError({ statusCode: 400, statusMessage: "name required" }) // nobody has to know the creator
  const job = getDb().prepare("SELECT candidates_json FROM identify_jobs WHERE model_id = ?").get(id) as { candidates_json: string | null } | undefined
  const candidates = JSON.parse(job?.candidates_json || "[]") as Scored[]
  try {
    const done = await applyIdentity(id, filing, candidates.find((c) => c.url === body.candidate) ?? null, "user")
    forgetKnowledge()
    return { ok: true, ...done }
  } catch (err) {
    throw createError({ statusCode: 500, statusMessage: (err as Error).message })
  }
})
