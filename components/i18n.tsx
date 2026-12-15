"use client";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { isLang, translate, type Key, type Lang } from "@/lib/i18n";

const LangCtx = createContext<{ lang: Lang; setLang: (l: Lang) => void }>({ lang: "en", setLang: () => {} });

export function LangProvider({ initial, children }: { initial: Lang; children: ReactNode }) {
  const [lang, set] = useState<Lang>(initial);
  const setLang = useCallback((l: Lang) => {
    if (!isLang(l)) return;
    document.cookie = `warp_lang=${l}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = l;
    set(l);
  }, []);
  return <LangCtx.Provider value={{ lang, setLang }}>{children}</LangCtx.Provider>;
}

export function useLang() {
  return useContext(LangCtx);
}
export function useT() {
  const { lang } = useContext(LangCtx);
  return useCallback((k: Key, vars?: Record<string, string | number>) => translate(lang, k, vars), [lang]);
}
