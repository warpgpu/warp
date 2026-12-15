/** Micro-dollars (string or bigint) to "$1.04", or more digits for tiny amounts. */
export function formatMicro(micro: string | bigint | number | null | undefined, digits?: number): string {
  if (micro == null) return "$0.00";
  const n = Number(micro) / 1e6;
  const d = digits ?? (Math.abs(n) > 0 && Math.abs(n) < 0.01 ? 6 : 2);
  return `${n < 0 ? "-" : ""}$${Math.abs(n).toFixed(d)}`;
}
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
}
export const short = (w: string) => `${w.slice(0, 4)}…${w.slice(-4)}`;
