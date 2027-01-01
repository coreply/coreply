export const locales = [
  { id: "en", name: "English" },
  { id: "zh-HK", name: "香港繁體" },
  { id: "zh-TW", name: "台灣繁體" },
  { id: "fr", name: "Français" },
  { id: "sv", name: "Svenska" },
  { id: "es", name: "Español" },
  { id: "de", name: "Deutsch" },
] as const;

export type Locale = (typeof locales)[number]["id"];
