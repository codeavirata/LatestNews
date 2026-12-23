import type { CSSProperties, ReactNode } from "react";

/**
 * Cover art for stories without a photo. Each section has its own drawing, and the
 * article's number picks the crop, tilt and colouring, so neighbours look different.
 * --bg, --ink and --pop come from the section's tint class in site.css.
 */
const spin = (n: number, f: (a: number, i: number) => ReactNode) => Array.from({ length: n }, (_, i) => f((360 / n) * i, i));

const DRAW: Record<string, () => ReactNode> = {
  // A gateway of nested arches with the sun behind it.
  desh: () => <><circle cx="160" cy="92" r="74" fill="var(--pop)" /><path d="M66 190V106a94 94 0 0 1 188 0v84h-34v-84a60 60 0 0 0-120 0v84z" fill="var(--ink)" /><path d="M118 190v-78a42 42 0 0 1 84 0v78h-26v-76a16 16 0 0 0-32 0v76z" fill="var(--bg)" /></>,
  // A globe with its meridians.
  duniya: () => <><circle cx="160" cy="94" r="78" fill="var(--pop)" /><g fill="none" stroke="var(--bg)" strokeWidth="7"><ellipse cx="160" cy="94" rx="34" ry="78" /><path d="M160 16v156M82 94h156M95 54h130M95 134h130" /></g><circle cx="238" cy="42" r="17" fill="var(--ink)" /><path d="M40 150C90 190 220 190 272 66" fill="none" stroke="var(--ink)" strokeWidth="7" strokeLinecap="round" /></>,
  // A ballot going into the box.
  rajniti: () => <><g transform="rotate(-7 160 60)"><rect x="114" y="10" width="92" height="104" rx="9" fill="var(--pop)" /><path d="m136 54 17 17 32-34" fill="none" stroke="var(--bg)" strokeWidth="12" strokeLinecap="round" strokeLinejoin="round" /></g><path d="M74 92h172a12 12 0 0 1 12 12v86H62v-86a12 12 0 0 1 12-12z" fill="var(--ink)" /><rect x="100" y="104" width="120" height="10" rx="5" fill="var(--bg)" /></>,
  // Rising bars and a rupee coin.
  karobar: () => <><g fill="var(--ink)"><rect x="54" y="130" width="40" height="60" rx="8" /><rect x="106" y="98" width="40" height="92" rx="8" /><rect x="158" y="62" width="40" height="128" rx="8" /></g><circle cx="232" cy="74" r="48" fill="var(--pop)" /><path d="M213 52h40M213 68h40M213 52h12c22 0 22 30 0 30h-10l28 24" fill="none" stroke="var(--bg)" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" /></>,
  // A cricket ball and stumps.
  khel: () => <><g fill="var(--ink)"><rect x="204" y="34" width="14" height="160" rx="7" /><rect x="232" y="34" width="14" height="160" rx="7" /><rect x="260" y="34" width="14" height="160" rx="7" /><rect x="202" y="22" width="34" height="9" rx="4.5" /><rect x="242" y="22" width="34" height="9" rx="4.5" /></g><circle cx="118" cy="100" r="68" fill="var(--pop)" /><g fill="none" stroke="var(--bg)" strokeLinecap="round"><path d="M88 42c22 36 22 82 0 116M110 36c24 40 24 88 0 128" strokeWidth="5" /><path d="M99 39c23 38 23 84 0 122" strokeWidth="13" strokeDasharray="2 12" /></g></>,
  // A film projector's two reels.
  manoranjan: () => <><path d="M150 168h150v24H150z" fill="var(--ink)" /><circle cx="150" cy="96" r="76" fill="var(--pop)" />{spin(5, (a, i) => <circle key={i} cx="150" cy="52" r="17" fill="var(--bg)" transform={`rotate(${a} 150 96)`} />)}<circle cx="150" cy="96" r="11" fill="var(--ink)" /><circle cx="262" cy="118" r="50" fill="var(--ink)" />{spin(5, (a, i) => <circle key={i} cx="262" cy="90" r="10" fill="var(--bg)" transform={`rotate(${a + 20} 262 118)`} />)}</>,
  // A chip.
  tech: () => <><g stroke="var(--ink)" strokeWidth="9" strokeLinecap="round">{[62, 86, 110, 134].map((y) => <path key={y} d={`M76 ${y}h168`} />)}{[124, 148, 172, 196].map((x) => <path key={x} d={`M${x} 14v168`} />)}</g><rect x="98" y="36" width="124" height="124" rx="20" fill="var(--pop)" /><rect x="126" y="64" width="68" height="68" rx="12" fill="var(--bg)" /><circle cx="160" cy="98" r="14" fill="var(--ink)" /></>,
  // An open book with a ribbon.
  shiksha: () => <><path d="M160 66c-28-22-66-26-104-18v112c38-8 76-4 104 18z" fill="var(--pop)" /><path d="M160 66c28-22 66-26 104-18v112c-38-8-76-4-104 18z" fill="var(--ink)" /><path d="M80 78c20-2 38 0 56 8M80 102c20-2 38 0 56 8" stroke="var(--bg)" strokeWidth="7" fill="none" strokeLinecap="round" /><path d="M212 40h30v62l-15-13-15 13z" fill="var(--bg)" /></>,
  // A heart with a pulse.
  sehat: () => <><path d="M160 178C96 138 72 108 72 76c0-46 60-64 88-20 28-44 88-26 88 20 0 32-24 62-88 102z" fill="var(--pop)" /><path d="M20 104h84l16-32 26 62 20-44 10 14h124" fill="none" stroke="var(--ink)" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" /></>,
};

const POSE = [
  { t: "translate(0 0)", v: "a" }, { t: "translate(-54 -34) scale(1.36)", v: "b" }, { t: "translate(10 -2) rotate(-6 160 90)", v: "c" },
  { t: "translate(-20 -4) scale(1.16)", v: "b" }, { t: "translate(-44 14) rotate(7 160 90) scale(1.08)", v: "a" },
];
export const Art = ({ category, seed }: { category: string; seed: number }) => {
  const pose = POSE[seed % POSE.length];
  return (
    <svg className={`art art-${pose.v}`} viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true" style={{ background: "var(--bg)" } as CSSProperties}>
      <g transform={pose.t}>{(DRAW[category] ?? DRAW.desh)()}</g>
    </svg>
  );
};
