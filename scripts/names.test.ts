// No names are left over from the copies of the sibling sites (S1 of the docs-site plan): this site
// is a copy of the fleet site, itself a copy of the objects, access and email sites in turn. Every
// tracked file outside the vendored theme (themes/) and bun.lock is scanned for any sibling's
// repo/package/domain name, its env names (the `_REF` and `_REPO` variables), its CSS class prefix
// and its custom-property prefix (this site's forms are `cs-`, `--cs-`, `CS_REF` and `CS_REPO`),
// and for the desktop app built on the fleet site's homepage. A hit fails, named `file:line`.
// The old names are spelled in pieces here so this file doesn't match itself.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");

/** each sibling: its name and its two-letter prefix */
const SIBLINGS: [string, string][] = [
  [["convex", "email"].join("-"), ["c", "e"].join("")],
  [["convex", "access"].join("-"), ["c", "a"].join("")],
  [["convex", "objects"].join("-"), ["c", "o"].join("")],
  [["convex", "fleet"].join("-"), ["f", "l"].join("")],
];

/** the product on the fleet site's homepage card: its name and its repository */
const PRODUCT = ["fleet", "deck"].join("");

/** what is looked for, and how a hit is described */
const PATTERNS: [string, RegExp][] = [
  [PRODUCT, new RegExp(PRODUCT, "i")],
  ...SIBLINGS.flatMap(([name, prefix]): [string, RegExp][] => [
    [name, new RegExp(name, "i")],
    [
      `${prefix.toUpperCase()}_REF or _REPO`,
      new RegExp(`\\b${prefix.toUpperCase()}_(REF|REPO)\\b`),
    ],
    [`a ${prefix}- class`, new RegExp(`\\b${prefix}-[a-z]`)],
    // after a regex escape (`\b` then the prefix) there is no word boundary before the prefix
    [`a ${prefix}- class after \\b`, new RegExp(`\\\\b${prefix}-`)],
    // the prefix on its own, as a string literal (`"xx-"`)
    [`the ${prefix}- prefix as a string`, new RegExp(`["'\`]${prefix}-["'\`]`)],
    [`--${prefix}- property`, new RegExp(`--${prefix}-`)],
  ]),
];

/** hits that are meant to stay: [file, a substring of the line]. Keep it short and explicit. */
const ALLOWED: [string, string][] = [
  // the README says which commits of the sibling sites this one mirrors
  [
    "README.md",
    `This site mirrors ${SIBLINGS[3][0]}-site at \`94b57a4\` (itself ${SIBLINGS[2][0]}-site \`498e028\`, ${SIBLINGS[1][0]}-site \`c398fb7\` and ${SIBLINGS[0][0]}-site \`a987cc9\`), renamed for convex-secrets`,
  ],
];

function trackedFiles(): string[] {
  const out = Bun.spawnSync(["git", "ls-files", "-z"], { cwd: root });
  expect(out.exitCode).toBe(0);
  return out.stdout
    .toString()
    .split("\0")
    .filter((f) => f && !f.startsWith("themes/") && f !== "bun.lock");
}

test("no tracked file outside themes/ carries a sibling site's name", () => {
  const files = trackedFiles();
  expect(files.length).toBeGreaterThan(0);
  const hits: string[] = [];
  for (const file of files) {
    const text = readFileSync(join(root, file), "utf8");
    if (text.includes("\0")) continue; // binary
    text.split("\n").forEach((line, i) => {
      for (const [what, re] of PATTERNS) {
        if (!re.test(line)) continue;
        if (ALLOWED.some(([f, s]) => f === file && line.includes(s))) continue;
        hits.push(`${file}:${i + 1}: ${what}: ${line.trim().slice(0, 120)}`);
      }
    });
  }
  expect(hits).toEqual([]);
});
