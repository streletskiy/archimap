// Only check URL hosts. Vite asset hashes and CSP nonces can contain "cdn" by chance.
export function hasCdnReference(html: string): boolean {
  for (const [, host] of html.matchAll(/(?:^|[\s"'\x60(=])(?:https?:)?\/\/([\w.-]+\.[a-z]{2,})\b/gi)) {
    if (/cdn|unpkg|fonts\.googleapis/i.test(host)) return true;
  }
  return false;
}
