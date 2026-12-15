"use client";
import Link from "next/link";
import { formatDuration, formatMicro } from "@/lib/client/format";
import { useT } from "@/components/i18n";
import { Backdrop, Gate, Roll, useNow } from "@/components/account/ui";
import { liveSpent, perSecondMicro, runSeconds, useMachine } from "./live";

/** What a dry-run machine's "Open" link shows: the billing clock, with no GPU behind it. */
export function DryPage({ id }: { id: string }) {
  return (
    <main className="page acct">
      <Backdrop />
      <Gate title="dry.gate.title">{() => <Dry id={id} />}</Gate>
    </main>
  );
}

function Dry({ id }: { id: string }) {
  const t = useT();
  const { machine: m, error, offset } = useMachine(id);
  const now = useNow(1000) + offset;

  if (error && !m)
    return (
      <div className="acct-gate">
        <h1 className="warp-in">{error.status === 404 ? t("machine.notFound") : t("machine.loadError")}</h1>
        <p className="muted">{error.message}</p>
        <Link className="btn btn-s" href="/machines">{t("machine.back")}</Link>
      </div>
    );
  if (!m) return <div className="skeleton" style={{ height: 320, maxWidth: 640, margin: "0 auto" }} aria-busy="true" />;

  if (!m.dry)
    return (
      <div className="acct-gate">
        <h1 className="warp-in">{t("dry.real.title")}</h1>
        <Link className="btn btn-p" href={`/m/${m.id}`}>{t("dry.toMachine")}</Link>
      </div>
    );

  const running = m.status === "running";
  return (
    <div className="dry-page">
      <section className="panel warp-card">
        <span className="dry-tag">{t("machine.dry")}</span>
        <h1 className="warp-in" style={{ marginTop: 18 }}>{t("dry.title")}</h1>
        <p className="muted">{t("dry.body")}</p>
        <div className="dry-clock"><Roll value={formatMicro(liveSpent(m, now), 4)} /></div>
        <p className="num">
          {m.cardName} · {formatMicro(perSecondMicro(m), 6)}{t("dry.perSecond")} · {formatDuration(runSeconds(m, now))}
        </p>
        <p className="hint">{running ? t("dry.running") : t("dry.stopped")}</p>
        <div className="actions" style={{ justifyContent: "center" }}>
          <Link className="btn btn-p" href={`/m/${m.id}`}>{running ? t("dry.manage") : t("dry.toMachine")}</Link>
        </div>
      </section>
    </div>
  );
}
