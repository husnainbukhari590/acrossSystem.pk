import { bucketLabel, bucketLongLabel, bucketStarts, resolveRange, startOfDayPKT } from "../lib/admin/time-range";

let n = 0;
function eq(actual: unknown, expected: unknown, name: string) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    console.error("✗", name, "\n  got     ", JSON.stringify(actual), "\n  expected", JSON.stringify(expected));
    process.exit(1);
  }
  n++;
  console.log("✓", name);
}

// 2026-12-10 20:00 UTC == 2026-12-11 01:00 PKT  → "today" in Karachi is the 11th
const now = new Date("2026-12-10T20:00:00Z");
eq(startOfDayPKT(now).toISOString(), "2026-12-10T19:00:00.000Z", "PKT day starts 19:00 UTC the evening before");

const d7 = resolveRange("7d", now);
eq(d7.to.toISOString(), "2026-12-11T19:00:00.000Z", "7d: exclusive end = start of tomorrow PKT");
eq(bucketStarts(d7), ["2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"], "7d: 7 daily buckets ending today (PKT)");

const d30 = resolveRange("30d", now);
const s30 = bucketStarts(d30);
eq([s30.length, s30[0], s30.at(-1)], [30, "2026-11-12", "2026-12-11"], "30d: 30 buckets");

const w = resolveRange("90d", now);
const sw = bucketStarts(w);
eq(sw.every((k) => new Date(`${k}T00:00:00Z`).getUTCDay() === 1), true, "90d: every weekly bucket starts on a Monday");
eq(sw.length >= 13 && sw.length <= 14, true, `90d: ~13–14 weekly buckets (${sw.length})`);
eq(w.from.getTime() <= w.to.getTime() - 90 * 86_400_000, true, "90d: aligned start never cuts the range short");

const m = resolveRange("12m", now);
const sm = bucketStarts(m);
eq([sm.length, sm[0], sm.at(-1)], [12, "2026-01-01", "2026-12-01"], "12m: 12 monthly buckets (Jan..Dec)");
const yearWrap = bucketStarts(resolveRange("12m", new Date("2027-02-10T10:00:00Z")));
eq([yearWrap[0], yearWrap.at(-1), yearWrap.length], ["2026-03-01", "2027-02-01", 12], "12m: crosses the year boundary");

eq(d30.prevTo.getTime(), d30.from.getTime(), "previous period ends where current begins");
eq(d30.to.getTime() - d30.from.getTime(), d30.from.getTime() - d30.prevFrom.getTime(), "previous period has equal length");

eq(bucketLabel("2026-12-05", "day"), "5 Dec", "day label");
eq(bucketLabel("2026-12-01", "month"), "Dec 26", "month label");
eq(bucketLongLabel("2026-12-07", "week"), "Week of 7 Dec 2026", "week long label");
console.log(`\nAll ${n} checks passed.`);
