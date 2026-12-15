"use client";
// Numbers that roll digit by digit, like an odometer. The text is read out once
// through aria-label; the digit columns are hidden from screen readers.
import { useEffect, useState } from "react";

export function Roll({ text, className }: { text: string; className?: string }) {
  // start at zeros so the first value rolls in
  const [shown, setShown] = useState(() => text.replace(/\d/g, "0"));
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(text));
    return () => cancelAnimationFrame(id);
  }, [text]);
  const chars = [...text];
  const now = [...shown];
  const sameShape = now.length === chars.length;
  return (
    <span className={`rollnum ${className ?? ""}`} role="img" aria-label={text}>
      {chars.map((ch, i) =>
        /\d/.test(ch) ? (
          <span className="d" key={`${chars.length}-${i}`} aria-hidden="true">
            <span className="col" style={{ transform: `translateY(${-(sameShape && /\d/.test(now[i]) ? +now[i] : 0) * 1.2}em)` }}>
              {"0123456789".split("").map((n) => (
                <span key={n}>{n}</span>
              ))}
            </span>
          </span>
        ) : (
          <span key={`${chars.length}-${i}`} aria-hidden="true">{ch}</span>
        ),
      )}
      <style href="warp-roll" precedence="default">{`
        .rollnum{display:inline-flex;vertical-align:bottom;line-height:1.2;height:1.2em;overflow:hidden;font-variant-numeric:tabular-nums}
        .rollnum .d{display:inline-block;height:1.2em;overflow:hidden}
        .rollnum .col{display:flex;flex-direction:column;transition:transform .55s cubic-bezier(.2,.9,.25,1.15)}
        .rollnum .col span{height:1.2em;display:block;text-align:center}
      `}</style>
    </span>
  );
}
