"use client";
// A light, slow tunnel for every page but home: tunnel and star field only,
// about 30 fps, dimmed under a scrim so page text stays readable.
// Usage: put <TunnelBackdrop /> once at the top of a page; content needs position:relative and z-index >= 2.
import { TunnelScene } from "./TunnelScene";

export function TunnelBackdrop() {
  return (
    <>
      <TunnelScene mode="backdrop" />
      <div className="tunnel-scrim-soft" aria-hidden="true" />
      <style>{`.tunnel-scrim-soft{position:fixed;inset:0;z-index:1;pointer-events:none;
        background:linear-gradient(180deg,rgba(12,12,12,.55) 0%,rgba(12,12,12,.7) 40%,rgba(12,12,12,.82) 100%)}`}</style>
    </>
  );
}
export default TunnelBackdrop;
