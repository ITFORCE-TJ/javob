/**
 * Reads `exp` from a JWT without verifying it. Only for deciding when to refresh: the API verifies
 * every token itself, so a forged cookie gains nothing here.
 */
export function jwtExpiresAt(token: string | undefined): number | null {
  if (!token) return null;
  const payload = token.split('.')[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(
      atob(
        payload
          .replace(/-/g, '+')
          .replace(/_/g, '/')
          .padEnd(Math.ceil(payload.length / 4) * 4, '='),
      ),
    ) as { exp?: unknown };
    return typeof json.exp === 'number' ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}

/** True when the token is missing or expires within `skewMs`. */
export function isExpiring(token: string | undefined, now = Date.now(), skewMs = 30_000): boolean {
  const exp = jwtExpiresAt(token);
  return exp === null || exp - skewMs <= now;
}
