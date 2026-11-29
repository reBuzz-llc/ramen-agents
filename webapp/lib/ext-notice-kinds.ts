// The starter's version of lib/ext-notice-kinds.ts: no item is a notice, none closes itself, and none has details.
type Item = { kind: string; sample?: unknown };

export const isNotice = (_d: Item): boolean => false;

export const closesItself = (_kind: string): boolean => false;

export function noticeDetails(_r: Record<string, unknown>): { why: string; refusals: string[]; page: string } | null {
  return null;
}

export function noticeAgain(_d: { kind: string; status: string }, _on: string): { kind: "none" } | { kind: "off"; why: string } | null {
  return null;
}
