export const THEME_OPTIONS = [
  { value: "system", label: "Sistema" },
  { value: "light", label: "Claro" },
  { value: "dark", label: "Escuro" },
  { value: "contrast", label: "Alto contraste" },
] as const;

export type ThemePreference = (typeof THEME_OPTIONS)[number]["value"];
export const THEME_STORAGE_KEY = "cmp-theme";
export const THEME_CHANGE_EVENT = "cmp-theme-change";

export function parseTheme(value: string | null | undefined): ThemePreference {
  return THEME_OPTIONS.find((option) => option.value === value)?.value ?? "system";
}

export function applyTheme(preference: ThemePreference) {
  const root = document.documentElement;
  root.dataset.themePreference = preference;
  root.dataset.theme = preference === "system"
    ? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")
    : preference;
}

// Runs before first paint; this static script contains no account or request data.
export const THEME_INIT_SCRIPT = `(function(){var p='system';try{var v=localStorage.getItem('cmp-theme');if(['system','light','dark','contrast'].indexOf(v)!==-1)p=v;}catch(e){}var r=document.documentElement;r.dataset.themePreference=p;r.dataset.theme=p==='system'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):p;})();`;
