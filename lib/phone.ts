/** Normalises Pakistani mobile numbers (0300…, +92 300…, 92300…, 300…) to 03XXXXXXXXX; null if invalid. */
export function normalizePkPhone(input: string): string | null {
  const digits = input.replace(/[\s\-()]/g, "");
  const m = /^(?:\+?92|0)?(3\d{9})$/.exec(digits);
  return m ? `0${m[1]}` : null;
}
