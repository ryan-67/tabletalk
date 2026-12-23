/**
 * Browser tabs send Origin on POST. Only the local spectator may call
 * /api/decide, so a page on another origin cannot spend the model key.
 */
export function isLocalOrigin(origin) {
  if (typeof origin !== "string" || origin.length === 0 || origin === "null") return false;
  let url;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  return url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "::1" || url.hostname === "[::1]";
}
