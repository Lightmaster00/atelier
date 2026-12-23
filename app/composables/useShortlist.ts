/** Models kept aside on the “Choose” page, shared by the household. */
export function useShortlist() {
  const ids = useState<number[]>("atelier-shortlist", () => [])
  const load = async () => { ids.value = await $fetch<number[]>("/api/shortlist", { params: { ids: 1 } }).catch(() => ids.value) }
  const has = (id: number) => ids.value.includes(id)
  async function toggle(id: number) {
    const before = ids.value
    const on = !has(id)
    ids.value = on ? [...before, id] : before.filter((i) => i !== id)
    try {
      if (on) await $fetch("/api/shortlist", { method: "POST", body: { model_id: id } })
      else await $fetch(`/api/shortlist/${id}`, { method: "DELETE" })
    } catch (err) {
      ids.value = before
      throw err
    }
  }
  return { ids, load, has, toggle }
}
