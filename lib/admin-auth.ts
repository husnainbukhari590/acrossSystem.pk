// Edge-safe (Web Crypto only): used by middleware AND by server actions.
// Single shared credential over HTTP Basic auth. FAIL-CLOSED: if ADMIN_USER /
// ADMIN_PASSWORD are not configured the admin area refuses every request.

const encoder = new TextEncoder();

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

/** Constant-time comparison of two equal-length digests. */
function digestsEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

export type AdminAuthResult = "ok" | "denied" | "misconfigured";

export async function checkAdminAuth(authorization: string | null): Promise<AdminAuthResult> {
  const user = process.env.ADMIN_USER;
  const pass = process.env.ADMIN_PASSWORD;
  if (!user || !pass || pass.length < 8) return "misconfigured";
  if (!authorization?.startsWith("Basic ")) return "denied";

  let decoded: string;
  try {
    const bytes = Uint8Array.from(atob(authorization.slice(6).trim()), (c) => c.charCodeAt(0));
    decoded = new TextDecoder().decode(bytes);
  } catch {
    return "denied";
  }
  const sep = decoded.indexOf(":");
  if (sep < 0) return "denied";

  // Hash first so comparison time doesn't depend on where the strings differ or on their length.
  const [gotUser, wantUser, gotPass, wantPass] = await Promise.all([
    sha256(decoded.slice(0, sep)),
    sha256(user),
    sha256(decoded.slice(sep + 1)),
    sha256(pass),
  ]);
  const userOk = digestsEqual(gotUser, wantUser);
  const passOk = digestsEqual(gotPass, wantPass);
  return userOk && passOk ? "ok" : "denied";
}
