import { all, now } from "../db.ts";
import { dayKey } from "../lib/text.ts";
import { num } from "../routes/helpers.ts";

export const dayLabel = (d: string, o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { ...o, timeZone: "UTC" });

/** Page reads for each of the last days, oldest first. */
export async function readsPerDay(days: number) {
  const keys = Array.from({ length: days }, (_, i) => dayKey(now() - (days - 1 - i) * 864e5));
  const by = Object.fromEntries((await all("select day,sum(count) n from page_views where day>=? group by day", keys[0])).map((r) => [r.day, Number(r.n)]));
  return keys.map((d) => ({ d, n: by[d] ?? 0 }));
}
export const ReadsChart = ({ data }: { data: { d: string; n: number }[] }) => {
  const days = data.length, total = data.reduce((a, b) => a + b.n, 0), top = Math.max(4, ...data.map((d) => d.n));
  const mag = 10 ** Math.floor(Math.log10(top / 2)), step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s * 2 >= top)!, max = step * 2;
  return <>
    <div className="chart" role="img" aria-label={`Page reads per day for ${days} days, ${num(total)} in total. The table below has every value.`}>
      <div className="axis">{[max, step, 0].map((t) => <span key={t} style={{ bottom: `${(t / max) * 100}%` }}>{num(t)}</span>)}</div>
      <div className="plot">{data.map((d, i) => <div key={d.d} className="slot" tabIndex={0} data-tip={`${dayLabel(d.d)}: ${num(d.n)}`}><i style={{ height: `${(d.n / max) * 100}%` }}></i>{(i === 0 || i === days - 1 || i === Math.floor(days / 2)) && <span>{dayLabel(d.d)}</span>}</div>)}</div>
    </div>
    <details><summary>Show as a table</summary><table><thead><tr><th>Day</th><th className="n">Page reads</th></tr></thead><tbody>{[...data].reverse().map((d) => <tr key={d.d}><td>{dayLabel(d.d)}</td><td className="n">{num(d.n)}</td></tr>)}</tbody></table></details>
  </>;
};
