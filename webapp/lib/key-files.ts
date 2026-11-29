import { chmod, link, lstat, readdir, unlink } from "node:fs/promises";
import path from "node:path";

export async function keyFileModes(dir: string): Promise<{ name: string; mode: number }[]> {
  const names = (await readdir(/*turbopackIgnore: true*/ dir).catch(() => [] as string[])).filter((f) => f.endsWith(".key"));
  const out: { name: string; mode: number }[] = [];
  for (const f of names) {
    const st = await lstat(/*turbopackIgnore: true*/ path.join(dir, f)).catch(() => null);
    if (st?.isFile()) out.push({ name: f.slice(0, -4), mode: st.mode });
  }
  return out;
}

export async function moveKeyFile(from: string, to: string, dir: string): Promise<void> {
  const inside = (p: string) => [dir, path.join(dir, "deleted")].includes(path.dirname(path.resolve(p)));
  if (!inside(from) || !inside(to)) throw new Error("a key file moves only inside the keys folder");
  const st = await lstat(/*turbopackIgnore: true*/ from).catch(() => null);
  if (!st?.isFile()) throw new Error("no such key file");
  try {
    await link(/*turbopackIgnore: true*/ from, to);
  } catch (err) {
    throw new Error((err as NodeJS.ErrnoException).code === "EEXIST" ? "a key file with that name is already there: nothing is overwritten" : "the key file could not be moved");
  }
  await chmod(/*turbopackIgnore: true*/ to, 0o600);
  await unlink(/*turbopackIgnore: true*/ from);
}

export async function fixKeyMode(name: string, dir: string): Promise<void> {
  const file = path.join(dir, `${name}.key`);
  const st = await lstat(/*turbopackIgnore: true*/ file).catch(() => null);
  if (!st?.isFile()) throw new Error("no such key file");
  await chmod(/*turbopackIgnore: true*/ file, 0o600);
}
