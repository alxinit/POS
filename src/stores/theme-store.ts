import { create } from "zustand";

export type ThemeMode = "light" | "dark";

function getInitialTheme(): ThemeMode {
  const storedTheme = window.localStorage.getItem("medina-pos-theme");
  const theme = storedTheme === "dark" || storedTheme === "light"
    ? storedTheme
    : window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.classList.toggle("dark", theme === "dark");
  return theme;
}

interface ThemeState {
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
}

export const useThemeStore = create<ThemeState>((set) => ({
  theme: getInitialTheme(),
  setTheme: (theme) => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    window.localStorage.setItem("medina-pos-theme", theme);
    set({ theme });
  },
}));
