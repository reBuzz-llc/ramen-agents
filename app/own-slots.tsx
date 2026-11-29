"use client";
// The seam's screens for features this copy of Peek does not have: each slot renders nothing.

export function LeadDrawerExtra(_: { leadId: string; lead: Record<string, unknown>; manages?: boolean; onHistory?: (history: unknown[]) => void }) {
  return null;
}

export function CompanySettingsExtra(_: { settings: Record<string, unknown>; owner: boolean }) {
  return null;
}
