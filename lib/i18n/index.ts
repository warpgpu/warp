// Interface text in six languages. English is the source; a missing key in
// another language falls back to English. Page copy that is long prose lives
// in the page and is translated there through t().
import en from "./en";
import es from "./es";
import pt from "./pt";
import fr from "./fr";
import zh from "./zh";
import ru from "./ru";

export const LANGS = { en: "English", es: "Español", pt: "Português", fr: "Français", zh: "中文", ru: "Русский" } as const;
export type Lang = keyof typeof LANGS;
export type Key = keyof typeof en;
export const DICTS: Record<Lang, Partial<Record<Key, string>>> = { en, es, pt, fr, zh, ru };
export const isLang = (s: unknown): s is Lang => typeof s === "string" && s in LANGS;

export function translate(lang: Lang, key: Key, vars?: Record<string, string | number>): string {
  let s = DICTS[lang][key] ?? en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
