/** Labels shared by the library pages. */
export function useLibraryNames() {
  const { t } = useI18n()
  const nobody = (c: string | null | undefined) => !c || c === "Inconnu"
  function categoryName(c: string) {
    const key = `category.${c}`, s = t(key)
    return s === key ? c.charAt(0).toUpperCase() + c.slice(1) : s
  }
  return { nobody, categoryName }
}
