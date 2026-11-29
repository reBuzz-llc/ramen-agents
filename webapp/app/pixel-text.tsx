import { rasterText, textWidth } from "@/vendor/pixelfx/src/core/font.js";

const FONT_H = { mini: 5, big: 7 } as const;

export function PixelText({ text, font = "big", k = 2, color = "currentColor", className = "" }: { text: string; font?: "mini" | "big"; k?: number; color?: string; className?: string }) {
  const s = text.replace(/…/g, "...").toUpperCase();
  const w = Math.max(1, textWidth(s, font));
  const h = FONT_H[font];
  let d = "";
  rasterText(s, font, (x: number, y: number) => {
    d += `M${x} ${y}h1v1h-1z`;
  });
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w * k} height={h * k} shapeRendering="crispEdges" role="img" aria-label={text} className={`inline-block align-middle ${className}`}>
      <path d={d} fill={color} />
    </svg>
  );
}

const MARKS: Record<"done" | "stuck", string[]> = {
  done: ["......#", ".....##", "#...##.", "##.##..", ".###...", "..#....", "......."],
  stuck: ["##...##", ".##.##.", "..###..", "..###..", ".##.##.", "##...##", "......."],
};
export function OutcomeMark({ outcome, k = 2, color = "currentColor" }: { outcome: "done" | "stuck"; k?: number; color?: string }) {
  let d = "";
  MARKS[outcome].forEach((row, y) => [...row].forEach((c, x) => (c === "#" ? (d += `M${x} ${y}h1v1h-1z`) : null)));
  return (
    <svg viewBox="0 0 7 7" width={7 * k} height={7 * k} shapeRendering="crispEdges" aria-hidden className="inline-block shrink-0 align-middle">
      <path d={d} fill={color} />
    </svg>
  );
}
