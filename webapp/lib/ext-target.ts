import { readFamily, saveFamily } from "./family";
import { ownTarget } from "./target-layer";

export const TARGET_OWN: { read: () => Promise<Record<string, unknown>>; save: (next: Record<string, string>) => Promise<void> } | null = {
  read: async () => (await readFamily())?.target ?? {},
  save: async (next) => {
    const fam = (await readFamily()) ?? { company: {}, target: {}, team: [], other: {} };
    const company = typeof fam.company.place === "string" ? { ...fam.company, place: next.market } : fam.company;
    await saveFamily({ ...fam, company, target: ownTarget(fam.target, next) });
  },
};
