// copyText: put text on the clipboard. Never throws; says whether it worked.

/** Copies `text`. True when copied; false when the browser refused or has no clipboard. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Copies `text` and passes `ok` or `fail` to `say`, for the usual "Copied." / "Copy failed" line. Returns whether it copied. */
export async function copyAndSay(text: string, say: (message: string) => void, ok: string, fail: string): Promise<boolean> {
  const done = await copyText(text);
  say(done ? ok : fail);
  return done;
}
