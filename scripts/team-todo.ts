// Put up, show or take off a to-do notice (lib/todo-notice.ts): a message to one person with a box they tick when it is
// done. Only this script sets one. Run as scripts/team-notice.ts is, with Peek's database in the environment:
//
//   node --import tsx --env-file=<env file> scripts/team-todo.ts --file <text file> [--tenant <slug>] [--dry-run]
//   node --import tsx --env-file=<env file> scripts/team-todo.ts --show [--tenant <slug>]
//   node --import tsx --env-file=<env file> scripts/team-todo.ts --clear <id> [--tenant <slug>]
//   node --import tsx --env-file=<env file> scripts/team-todo.ts --set-lead <id> --lead <lead id> [--tenant <slug>]
// A file may hold "Lead: <lead id>" on one line: the to-do then shows "Open lead", which opens that lead over the page.
//
// The file: one line "To: <name or email>", at most one "Link: https://…", the rest is the message as plain text. The same
// message already open for the person is not put up twice. It prints counts, never a name, key or address.
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db } from "../lib/db";
import { tenants } from "../lib/db/schema";
import { addTodo, allTodos, clearTodo, personNamed, setTodoLead, todoFromFile, todosFor } from "../lib/todo-notice";

const args = process.argv.slice(2);
const opt = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] ?? "" : "");
const die = (m: string): never => {
  console.error(`team-todo: ${m}`);
  process.exit(1);
};

async function main() {
  const file = opt("--file");
  if ([!!file, args.includes("--show"), args.includes("--clear"), args.includes("--set-lead")].filter(Boolean).length !== 1) die("say one of: --file <text file>, --show, --clear <id>, --set-lead <id> --lead <lead id>");
  const parsed = file ? todoFromFile(readFileSync(file, "utf8")) : null;
  if (parsed && "problem" in parsed) die(parsed.problem);
  const d = await db();
  const slug = opt("--tenant");
  const q = d.select({ id: tenants.id, settings: tenants.settings }).from(tenants);
  const rows = await (slug ? q.where(eq(tenants.slug, slug)) : q.limit(2));
  if (!rows[0]) die(slug ? `no company with the slug ${slug}` : "no company yet");
  if (!slug && rows.length > 1) die("more than one company: say which with --tenant <slug>");
  const t = rows[0];
  if (args.includes("--show")) {
    const all = allTodos(t.settings);
    for (const n of all) console.log(`team-todo: ${n.id} set ${n.setAt}, ${n.doneAt ? `ticked ${n.doneAt}` : "not ticked"}, ${n.text.length} characters${n.lead ? ", opens a lead" : ""}`);
    console.log(`team-todo: ${all.filter((n) => !n.doneAt).length} open, ${all.filter((n) => n.doneAt).length} ticked`);
    return process.exit(0);
  }
  if (args.includes("--clear")) {
    console.log(`team-todo: ${(await clearTodo(d, t.id, opt("--clear"))) ? "taken off" : "no to-do with that id"}`);
    return process.exit(0);
  }
  if (args.includes("--set-lead")) {
    console.log(`team-todo: ${(await setTodoLead(d, t.id, opt("--set-lead"), opt("--lead"))) ? "the to-do now opens that lead" : "no open to-do with that id, or that is no lead's id"}`);
    return process.exit(0);
  }
  const n = parsed as { to: string; text: string; link?: string; lead?: string };
  const person = await personNamed(d, t.id, n.to);
  if (!person) return die("the To: line names no active person, or more than one");
  if (todosFor(t.settings, person.id).some((x) => x.text === n.text)) die("the same message is already open for that person");
  const line = `${n.text.length} characters, ${n.text.split("\n").length} line(s), ${n.link ? "one link" : "no link"}, ${n.lead ? "one lead" : "no lead"}, to one person`;
  if (args.includes("--dry-run")) {
    console.log(`team-todo: would put up ${line}\n---\n${n.text}${n.link ? `\nLink: ${n.link}` : ""}\n---`);
    return process.exit(0);
  }
  const put = await addTodo(d, t.id, { text: n.text, link: n.link, lead: n.lead, toUser: person.id, toName: person.name });
  console.log(`team-todo: put up ${line} (id ${put.id})`);
  process.exit(0);
}

main().catch((err) => die(err instanceof Error ? err.message.replace(/postgres(ql)?:\/\/\S+/g, "[address]") : String(err)));
