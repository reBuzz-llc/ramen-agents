// The starter's version of lib/ext-site-focus.ts: there are no site-focus questions in
// the starter, so a reply finds none.
export async function sendFocusReply(_item?: unknown, _note?: string): Promise<{ error: string; status: number } | null> {
  return { error: "no such question", status: 404 };
}
