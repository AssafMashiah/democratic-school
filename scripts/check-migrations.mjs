// Guards production data. Run in CI on every pull request and push.
// 1. Migrations are append-only: a file that exists on the base branch must not change.
// 2. Migration names are NNNN_name.sql with consecutive numbers.
// 3. New migrations may only add: no DROP, DELETE, UPDATE, REPLACE, RENAME or TRUNCATE.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";

const base = process.argv[2];
const files = readdirSync("migrations").filter(f => f.endsWith(".sql")).sort();
const errors = [];

files.forEach((file, index) => {
  const match = /^(\d{4})_[a-z0-9_]+\.sql$/.exec(file);
  if (!match) errors.push(`${file}: name must look like 0005_short_name.sql`);
  else if (Number(match[1]) !== index + 1) errors.push(`${file}: expected number ${String(index + 1).padStart(4, "0")}`);
});

let existing = new Set();
if (base) {
  const list = execFileSync("git", ["ls-tree", "--name-only", base, "migrations/"], { encoding: "utf8" });
  existing = new Set(list.split("\n").filter(Boolean).map(p => p.replace(/^migrations\//, "")));
  for (const file of existing) {
    if (!files.includes(file)) { errors.push(`${file}: applied migrations must never be deleted or renamed`); continue; }
    const before = execFileSync("git", ["show", `${base}:migrations/${file}`], { encoding: "utf8" });
    if (before !== readFileSync(`migrations/${file}`, "utf8")) errors.push(`${file}: applied migrations must never be edited; add a new file instead`);
  }
}

const destructive = /\b(DROP|DELETE|UPDATE|REPLACE|RENAME|TRUNCATE)\b/i;
for (const file of files.filter(f => !existing.has(f))) {
  const sql = readFileSync(`migrations/${file}`, "utf8").replace(/--.*$/gm, "");
  if (destructive.test(sql)) errors.push(`${file}: destructive statement found; production data changes need the owner's manual review, not a migration`);
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`Migrations OK (${files.length} files${base ? `, compared with ${base}` : ""})`);
