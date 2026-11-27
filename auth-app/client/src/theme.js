// theme.js — light/dark switching.
// index.html already set data-theme before the page painted; these helpers
// read it and change it. The choice is remembered in localStorage.
export const getTheme = () =>
  document.documentElement.dataset.theme === "light" ? "light" : "dark";

export function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem("theme", theme);
  } catch {
    // private mode / blocked storage: the theme just won't be remembered
  }
}
