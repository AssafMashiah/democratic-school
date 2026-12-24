// Guards the production D1 database (family submissions) against destructive schema changes.
// Run: node src/check-migrations.mjs [base-git-ref]
//  1. Migration files are numbered 0001_name.sql, in order, with no gaps or duplicates.
//  2. Migrations already on the base ref (default origin/main) are never edited, renamed or deleted:
//     production has applied them, so changing one would make prod and the repo disagree.
//  3. New migrations contain no destructive statements (DROP, DELETE, UPDATE, TRUNCATE, REPLACE,
//     RENAME) unless the file carries `-- allow-destructive: <reason>` and the owner approved it.
//  4. All migrations apply cleanly on an empty database, and rows written before each new
//     migration survive it unchanged.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const dir = new URL("../migrations/", import.meta.url);
const files = readdirSync(dir).filter(f => f.endsWith(".sql")).sort();
const read = f => readFileSync(new URL(f, dir), "utf8");

files.forEach((file, i) => {
  assert.match(file, /^\d{4}_[a-z0-9_]+\.sql$/, `${file}: name must look like 0005_short_name.sql`);
  assert.equal(Number(file.slice(0, 4)), i + 1, `${file}: migrations must be numbered 0001.. with no gaps`);
});

const base = process.argv[2] || process.env.MIGRATIONS_BASE_REF || "origin/main";
let baseFiles = null;
try {
  baseFiles = execFileSync("git", ["ls-tree", "--name-only", base, "migrations/"], { encoding: "utf8" })
    .split("\n").filter(Boolean).map(p => p.replace(/^migrations\//, "")).filter(f => f.endsWith(".sql"));
} catch {
  console.warn(`Base ref ${base} not found: skipping the immutability check.`);
}
const applied = new Set(baseFiles ?? []);
if (baseFiles) {
  for (const file of baseFiles) {
    assert.ok(files.includes(file), `${file} exists on ${base} and must not be deleted or renamed`);
    const before = execFileSync("git", ["show", `${base}:migrations/${file}`], { encoding: "utf8" });
    assert.equal(read(file), before, `${file} is already applied in production and must not be edited; add a new migration instead`);
  }
}

const destructive = /\b(DROP\s+(TABLE|INDEX|VIEW|TRIGGER|COLUMN)|DELETE\s+FROM|UPDATE\s+\w+\s+SET|TRUNCATE|REPLACE\s+INTO|INSERT\s+OR\s+REPLACE|RENAME\s+(TO|COLUMN))\b/i;
const stripComments = sql => sql.replace(/--.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
for (const file of files.filter(f => !applied.has(f))) {
  const sql = read(file);
  if (destructive.test(stripComments(sql)) && !/^--\s*allow-destructive:\s*\S/m.test(sql)) {
    assert.fail(`${file} contains a destructive statement. Prefer an additive change; if it is truly needed, ` +
      "add `-- allow-destructive: <reason>`, back up D1 first and get the owner's approval.");
  }
}

// Apply in order. Before each migration, write a canary row into every table and check it survives.
const db = new DatabaseSync(":memory:");
const tables = () => db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(r => r.name);
const snapshot = () => Object.fromEntries(tables().map(t => [t, JSON.stringify(db.prepare(`SELECT * FROM "${t}" ORDER BY rowid`).all())]));
const canary = table => {
  const all = db.prepare(`PRAGMA table_info("${table}")`).all();
  // SQLite fills in a primary key only when it is one INTEGER column.
  const automatic = all.filter(c => c.pk).length === 1;
  const cols = all.filter(c => !(automatic && c.pk && c.type === "INTEGER"));
  const allowed = { phone: "0500000000", kind: "background" }; // columns with a CHECK
  const values = cols.map((c, i) => (allowed[c.name] ?? `canary-${table}-${i}-${Math.random()}`));
  db.prepare(`INSERT INTO "${table}" (${cols.map(c => `"${c.name}"`).join(",")}) VALUES (${cols.map(() => "?").join(",")})`).run(...values);
};
for (const file of files) {
  for (const table of tables()) canary(table);
  const before = snapshot();
  try {
    db.exec(read(file));
  } catch (error) {
    assert.fail(`${file} failed to apply: ${error.message}`);
  }
  const after = snapshot();
  for (const [table, rows] of Object.entries(before)) {
    assert.ok(table in after, `${file} removed table ${table}`);
    const old = JSON.parse(rows), now = JSON.parse(after[table]);
    assert.equal(now.length, old.length, `${file} changed the number of rows in ${table}`);
    old.forEach((row, i) => {
      for (const [col, value] of Object.entries(row)) assert.deepEqual(now[i][col], value, `${file} changed ${table}.${col}`);
    });
  }
}
console.log(`Migration checks passed (${files.length} migrations, ${files.length - applied.size} new).`);
