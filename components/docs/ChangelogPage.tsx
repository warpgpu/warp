"use client";
import type { ChangelogEntry } from "@/app/changelog/entries";
import type { Key } from "@/lib/i18n";
import { useLang, useT } from "@/components/i18n";
import { DocHead, DocShell, useFlyIn } from "./ui";

function prLink(pr: string, github: string): { href: string; n: string | null } | null {
  const v = pr.trim();
  if (!v) return null;
  if (/^\d+$/.test(v)) return { href: `${github.replace(/\/+$/, "")}/pull/${v}`, n: v };
  if (/^https:\/\//.test(v)) return { href: v, n: v.match(/\/pull\/(\d+)/)?.[1] ?? null };
  return null;
}

export function ChangelogPage({ entries, github }: { entries: ChangelogEntry[]; github: string }) {
  const t = useT();
  const { lang } = useLang();
  const ref = useFlyIn();
  const day = (d: string) => {
    const date = new Date(`${d}T12:00:00Z`);
    return Number.isNaN(date.getTime()) ? d : date.toLocaleDateString(lang, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
  };
  return (
    <DocShell>
      <DocHead kicker={t("changelog.kicker")} title={t("changelog.title")} sub={t("changelog.sub")} />
      <div ref={ref} style={{ maxWidth: 860 }}>
        {entries.length === 0 ? (
          <p className="panel dc-muted">{t("changelog.empty")}</p>
        ) : (
          <ol className="dc-log">
            {entries.map((e, i) => {
              const pr = prLink(e.pr, github);
              return (
                <li key={e.id} className="dc-fly" style={{ ["--i" as string]: Math.min(i, 6) }}>
                  <article className="panel dc-entry" aria-labelledby={`e-${e.id}`}>
                    <div className="dc-entry-top">
                      <time className="dc-date" dateTime={e.date}>{day(e.date)}</time>
                      {pr ? (
                        <a className="dc-pr" href={pr.href} rel="noopener">{pr.n ? t("changelog.pr", { n: pr.n }) : t("changelog.prLink")}</a>
                      ) : (
                        <span className="dc-pr dc-muted">{t("changelog.noPr")}</span>
                      )}
                    </div>
                    <h2 id={`e-${e.id}`}>{e.title ?? t(`changelog.${e.id}.title` as Key)}</h2>
                    <p style={{ marginTop: 8 }}>{e.what ?? t(`changelog.${e.id}.what` as Key)}</p>
                  </article>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </DocShell>
  );
}
