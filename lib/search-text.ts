// Search boxes feed straight into SQL `LIKE` filters. PostgreSQL refuses NUL (and a lone surrogate half makes the
// query engine choke), so a stray `%00` in a URL would otherwise turn into a 500. Pure: no database, no framework.

/**
 * Makes free text safe to search with: control characters (NUL, tabs, newlines…) become spaces, runs of whitespace
 * collapse, the ends are trimmed, the result is capped at `max` UTF-16 units — and a cap that lands in the middle
 * of an emoji drops the orphaned half.
 */
export function cleanSearchText(raw: string, max: number): string {
  const cut = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  return /[\ud800-\udbff]$/.test(cut) ? cut.slice(0, -1).trimEnd() : cut;
}

/**
 * Prisma's `contains` / `startsWith` do NOT escape the SQL `LIKE` wildcards, so "50%" would also match "500" and "_"
 * would match everything. Escape them (PostgreSQL's default escape character is the backslash) and a search for a
 * `%` finds a literal `%`. Use at every place user text goes into a `contains` filter.
 */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, "\\$&");
}
