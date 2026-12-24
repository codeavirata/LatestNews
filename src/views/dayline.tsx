import { dayKey } from "../lib/text.ts";
import { now, type Row } from "../db.ts";

const HOUR = 3600e3, MOST = 5;
const clock = (t: number) => new Date(t).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", timeStyle: "short" });
export const dayStart = () => Date.parse(`${dayKey()}T00:00:00+05:30`);

/** Today from midnight to midnight, Indian time. Stories hang from the line under the hour they went out or will go out. */
export const DayLine = ({ out, next }: { out: Row[]; next: Row[] }) => {
  const from = dayStart(), at = Math.min(1, (now() - from) / (24 * HOUR)) * 100;
  const all = [...out.map((a) => ({ id: a.id, title: a.title, t: Number(a.published_at), live: true })), ...next.map((a) => ({ id: a.id, title: a.title, t: Number(a.publish_at), live: false }))].sort((a, b) => a.t - b.t);
  const hours = Array.from({ length: 24 }, (_, h) => all.filter((a) => Math.floor((a.t - from) / HOUR) === h));
  return <div className="day" role="group" aria-label="Stories by the hour, today">
    <div className="rule"><i style={{ width: `${at}%` }}></i><b style={{ left: `${at}%` }}>{clock(now())}</b></div>
    <div className="hours">{hours.map((list, h) => <div key={h} className={h > 17 ? "late" : undefined}>
      {h % 3 === 0 && <span className="h" aria-hidden="true">{h ? (h < 12 ? `${h} am` : h === 12 ? "Noon" : `${h - 12} pm`) : "Midnight"}</span>}
      {list.slice(0, MOST).map((a) => { const tip = `${clock(a.t)}${a.live ? "" : ", scheduled"}: ${a.title || "(No headline)"}`; return <a key={a.id} href={`/workspace/edit/${a.id}`} className={a.live ? undefined : "to-come"} aria-label={tip} data-tip={tip}></a>; })}
      {list.length > MOST && <span className="more">+{list.length - MOST}</span>}
    </div>)}</div>
  </div>;
};
