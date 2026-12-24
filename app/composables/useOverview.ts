export interface Pic { cover: string | null; drawing: string | null }
export interface Counts { models: number; waiting: number; shortlist: number; queue: number; printers: number; drops: number; categories: Array<{ value: string; count: number }> }
/** Numbers shown in the navigation, shared by every page. */
export function useOverview() {
  const counts = useState<Counts | null>("atelier-counts", () => null)
  const refresh = async () => { counts.value = (await $fetch<{ counts: Counts }>("/api/overview", { query: { counts: 1 } }).catch(() => null))?.counts ?? counts.value }
  return { counts, refresh }
}
