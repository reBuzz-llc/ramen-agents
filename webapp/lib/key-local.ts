
/** The words the page shows for it. */
export const NO_KEY_HERE = "on this Mac, no key";

export function noKeyHere(p: { keyFile?: string; baseUrl?: string }, keysDir: string): boolean {
  const file = p.keyFile ?? "";
  let host = "";
  try {
    host = new URL(p.baseUrl ?? "").hostname;
  } catch {
    return false;
  }
  if (!/^(localhost|127(\.\d+){3}|\[::1\])$/.test(host)) return false;
  return file.slice(0, Math.max(0, file.lastIndexOf("/"))) !== keysDir.replace(/\/+$/, "");
}
