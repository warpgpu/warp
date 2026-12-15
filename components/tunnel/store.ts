"use client";
// A small shared store that drives the tunnel scene. The page writes to it
// (card, time, setup, scroll station, boost); the scene reads it every frame.
// Plain object + listeners so the render loop never waits on React.

export interface TunnelCard {
  key: string;
  name: string;
  model: string;
  usdPerHour: number;
  available: number;
  total: number;
}

export interface TunnelState {
  card: TunnelCard | null;
  minutes: number;
  setup: number;
  hoverSetup: number;
  hover: string | null; // card key under the pointer in the market table
  boostAt: number; // performance.now() of the last "Rent a GPU" press
  pulse: number; // set to 1 on a setup change; the scene clears it
  sec: number; // scroll station index
  secT: number; // progress through that station, 0..1
  market: TunnelCard[]; // cards shown as signs in the market station
  marketVersion: number;
}

export const tunnel: TunnelState = {
  card: null,
  minutes: 30,
  setup: 0,
  hoverSetup: -1,
  hover: null,
  boostAt: 0,
  pulse: 0,
  sec: 0,
  secT: 0.5,
  market: [],
  marketVersion: 0,
};

type Listener = () => void;
const listeners = new Set<Listener>();

export function setTunnel(p: Partial<TunnelState>) {
  if (p.market) p.marketVersion = tunnel.marketVersion + 1;
  Object.assign(tunnel, p);
  listeners.forEach((l) => l());
}

export function subscribeTunnel(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Full warp for 0.8 s, then it settles. */
export function warp() {
  setTunnel({ boostAt: performance.now() });
}

/** The physical look of a card, from its model name. */
export interface CardShape {
  passive: boolean;
  fans: number;
  blower: boolean;
  len: number;
  h: number;
  thick: number;
  alu: boolean;
}

export function cardShape(model: string, name: string): CardShape {
  const m = model.toLowerCase();
  const passive = /^(a100|a40|a30|a10|h100|h200|h800|b200|b300|v100|t4|p40|p4|p100|l4|l40|gb200|mi)/.test(m);
  const alu = /^(a100|h100|h200|b200|b300|v100|gb200)/.test(m);
  if (passive) {
    const small = /^(t4|p4|l4)/.test(m);
    return { passive, fans: 0, blower: false, len: small ? 1.9 : m.startsWith("v100") ? 3.0 : m.startsWith("h") ? 3.6 : 3.4, h: small ? 0.85 : 1.25, thick: small ? 0.3 : 0.45, alu };
  }
  if (/pro6000|a6000|6000/.test(m)) return { passive, fans: 1, blower: true, len: 3.7, h: 1.25, thick: 0.45, alu: false };
  if (/4000|5000|a4000|a5000|m4000|1050/.test(m) || /1050|1660|4000/.test(name)) return { passive, fans: 1, blower: false, len: 2.6, h: 1.25, thick: 0.3, alu: false };
  if (/4090|5090|4080|3090ti/.test(m)) return { passive, fans: 3, blower: false, len: 3.9, h: 1.25, thick: 0.7, alu: false };
  return { passive, fans: 2, blower: false, len: 3.5, h: 1.25, thick: 0.6, alu: false };
}
