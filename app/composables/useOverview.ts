export interface Pic { cover: string | null; drawing: string | null }
export interface Counts { models: number; waiting: number; shortlist: number; queue: number; printers: number; drops: number; categories: Array<{ value: string; count: number }> }
export interface Activity { what: string; done?: number; total?: number }
/** Numbers shown in the navigation, shared by every page. */
export function useOverview() {
  const counts = useState<Counts | null>("atelier-counts", () => null)
  const activity = useState<Activity | null>("atelier-activity", () => null)
  const refresh = async () => {
    const now = await $fetch<{ counts: Counts; activity: Activity | null }>("/api/overview", { query: { counts: 1 } }).catch(() => null)
    if (now) { counts.value = now.counts; activity.value = now.activity }
  }
  return { counts, activity, refresh }
}
