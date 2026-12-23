export type Theme = "auto" | "light" | "dark"

/** Light, dark, or the setting of the device. */
export function useTheme() {
  const theme = useState<Theme>("atelier-theme", () => "auto")
  function apply() {
    const dark = theme.value === "dark" || (theme.value === "auto" && matchMedia("(prefers-color-scheme: dark)").matches)
    document.documentElement.dataset.theme = dark ? "dark" : "light"
  }
  function initTheme() {
    try {
      const saved = localStorage.getItem("atelier-theme")
      if (saved === "light" || saved === "dark") theme.value = saved
    } catch { /* private browsing */ }
    apply()
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", apply)
  }
  function cycleTheme() {
    theme.value = theme.value === "auto" ? "light" : theme.value === "light" ? "dark" : "auto"
    try { localStorage.setItem("atelier-theme", theme.value) } catch { /* ignore */ }
    apply()
  }
  return { theme, cycleTheme, initTheme }
}
