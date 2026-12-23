import path from "node:path";

/**
 * Resolve a request path inside dist. Returns null when the resolved file
 * would escape the dist directory, including prefix tricks such as
 * `<dist>-backup`.
 */
export function resolveStaticPath(distDir, requestPath) {
  const dist = path.resolve(distDir);
  let relative = requestPath || "/";
  if (relative.includes("\0")) return null;
  if (relative === "/") relative = "/index.html";
  // Keep ".." segments. Resolving them against dist, then checking the
  // directory prefix, is what stops both traversal and "<dist>-backup".
  const trimmed = relative.replace(/^\/+/, "");
  const resolved = path.resolve(dist, trimmed);
  if (resolved === dist || resolved.startsWith(dist + path.sep)) return resolved;
  return null;
}
