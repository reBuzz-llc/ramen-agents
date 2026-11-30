import { teamPeople } from "./family";

export const SEND_TEAM: (() => Promise<string[]>) | null = async () => (await teamPeople()).map((n) => n.split(" ")[0]);
