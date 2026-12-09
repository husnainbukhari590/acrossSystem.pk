// Pure date maths for dashboard ranges. All bucket boundaries are Pakistan Standard Time
// (UTC+5, no DST) so "today" and "this week" match the shop owner's calendar, not the server's.

export const PKT_OFFSET_MS = 5 * 3_600_000;
const DAY_MS = 86_400_000;

/** "YYYY-MM-DD" of the Pakistan calendar day containing `d`. */
export function pktDateString(d: Date): string {
  return new Date(d.getTime() + PKT_OFFSET_MS).toISOString().slice(0, 10);
}

/** 00:00 PKT of a "YYYY-MM-DD" calendar day, as a UTC instant. Null when it isn't a real date. */
export function parsePktDate(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const utc = new Date(Date.UTC(y, mo - 1, d));
  if (utc.getUTCFullYear() !== y || utc.getUTCMonth() !== mo - 1 || utc.getUTCDate() !== d) return null;
  return new Date(utc.getTime() - PKT_OFFSET_MS);
}

export type RangeKey = "7d" | "30d" | "90d" | "12m";
export type Bucket = "day" | "week" | "month";

export const RANGES: Record<RangeKey, { label: string; bucket: Bucket }> = {
  "7d": { label: "Last 7 days", bucket: "day" },
  "30d": { label: "Last 30 days", bucket: "day" },
  "90d": { label: "Last 90 days", bucket: "week" },
  "12m": { label: "Last 12 months", bucket: "month" },
};
export const RANGE_KEYS = Object.keys(RANGES) as RangeKey[];

export function parseRange(value: unknown): RangeKey {
  return typeof value === "string" && value in RANGES ? (value as RangeKey) : "30d";
}

/** Start of the PKT calendar day containing `d`, as a UTC instant. */
export function startOfDayPKT(d: Date): Date {
  const local = d.getTime() + PKT_OFFSET_MS;
  return new Date(Math.floor(local / DAY_MS) * DAY_MS - PKT_OFFSET_MS);
}

export type ResolvedRange = {
  key: RangeKey;
  label: string;
  bucket: Bucket;
  from: Date; // inclusive
  to: Date; // exclusive (start of tomorrow, PKT) — so today is fully included
  prevFrom: Date;
  prevTo: Date;
};

export function resolveRange(key: RangeKey, now: Date = new Date()): ResolvedRange {
  const { label, bucket } = RANGES[key];
  const to = new Date(startOfDayPKT(now).getTime() + DAY_MS);

  let from: Date;
  if (key === "12m") {
    const local = new Date(now.getTime() + PKT_OFFSET_MS);
    from = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - 11, 1) - PKT_OFFSET_MS);
  } else {
    const days = key === "7d" ? 7 : key === "30d" ? 30 : 90;
    from = new Date(to.getTime() - days * DAY_MS);
    if (bucket === "week") {
      // Align to the Monday on/before `from` so the first bucket is a whole week, not a stub.
      const local = new Date(from.getTime() + PKT_OFFSET_MS);
      const sinceMonday = (local.getUTCDay() + 6) % 7;
      from = new Date(from.getTime() - sinceMonday * DAY_MS);
    }
  }
  const span = to.getTime() - from.getTime();
  return { key, label, bucket, from, to, prevFrom: new Date(from.getTime() - span), prevTo: from };
}

/** Every bucket start in the range as "YYYY-MM-DD" (PKT local date), oldest first. */
export function bucketStarts(range: Pick<ResolvedRange, "from" | "to" | "bucket">): string[] {
  const out: string[] = [];
  let cur = new Date(range.from.getTime() + PKT_OFFSET_MS); // read with getUTC* → PKT fields
  const end = range.to.getTime() + PKT_OFFSET_MS;
  while (cur.getTime() < end) {
    out.push(cur.toISOString().slice(0, 10));
    cur =
      range.bucket === "day"
        ? new Date(cur.getTime() + DAY_MS)
        : range.bucket === "week"
          ? new Date(cur.getTime() + 7 * DAY_MS)
          : new Date(Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth() + 1, 1));
  }
  return out;
}

const fmt = (key: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${key}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", ...opts });

/** Short axis label. */
export function bucketLabel(key: string, bucket: Bucket): string {
  return bucket === "month" ? fmt(key, { month: "short", year: "2-digit" }) : fmt(key, { day: "numeric", month: "short" });
}

/** Long tooltip / table label. */
export function bucketLongLabel(key: string, bucket: Bucket): string {
  if (bucket === "month") return fmt(key, { month: "long", year: "numeric" });
  if (bucket === "week") return `Week of ${fmt(key, { day: "numeric", month: "short", year: "numeric" })}`;
  return fmt(key, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}
