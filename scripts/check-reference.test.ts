import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkReference } from "./check-reference";

const temps: string[] = [];
afterAll(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

/** Writes `files` (path → contents) under a fresh temp dir and returns the dir. */
function fixture(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "fl-reference-test-"));
  temps.push(dir);
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), contents);
  }
  return dir;
}

const page = (body: string) =>
  `<!doctype html><html><body>${body}</body></html>`;
const PATH = "reference/sending/index.html";
const site = (body: string) => fixture({ [PATH]: page(body) });

const label = (name: string) =>
  `<p class="fl-label" data-label="${name}">${name}</p>\n`;
const row = (name: string, type: string, rest = "") =>
  `<li class="fl-row"><span class="fl-row-head"><code class="fl-name">${name}</code> <span class="fl-type">${type}</span></span>${rest}</li>`;

describe("check-reference", () => {
  test("passes a transformed page", () => {
    const dir = site(
      `<h2 class="fl-entry" id="send"><code>send</code></h2>` +
        label("Parameters") +
        `<ul>${row("to", "string")}${row(
          "options",
          "object",
          `<ul>${row("cc", "string")}${row("bcc", "string")}</ul>`,
        )}</ul>`,
    );
    expect(checkReference(dir)).toEqual([]);
  });

  test("reports an entry heading without fl-entry", () => {
    const dir = site(
      `<h2 data-hextra-search-id="send"><code>send</code><span class="subheading-anchor" id="send"></span></h2>`,
    );
    const problems = checkReference(dir);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("entry heading without fl-entry: send");
    expect(problems[0]).toStartWith(`/${PATH}: `);
  });

  test("ignores a prose heading that mentions code", () => {
    const dir = site(
      `<h2 data-hextra-search-id="migrating-from-resend">Migrating from <code>resend</code><span class="hx:absolute hx:-mt-20" id="migrating-from-resend"></span>\n    <a href="#migrating-from-resend" class="subheading-anchor" aria-label="Permalink for this section"></a></h2>`,
    );
    expect(checkReference(dir)).toEqual([]);
  });

  test("reports a code-only heading with Hextra's anchor markup", () => {
    const dir = site(
      `<h3 data-hextra-search-id="suppressionslist"><code>suppressions.list</code><span class="hx:absolute hx:-mt-20" id="suppressionslist"></span>\n    <a href="#suppressionslist" class="subheading-anchor" aria-label="Permalink for this section"></a></h3>`,
    );
    expect(checkReference(dir)).toEqual([
      `/${PATH}: entry heading without fl-entry: suppressions.list`,
    ]);
  });

  test("ignores plain-text headings", () => {
    const dir = site(
      `<h2 data-hextra-search-id="constructor-options">Constructor options<span class="subheading-anchor" id="constructor-options"></span></h2>`,
    );
    expect(checkReference(dir)).toEqual([]);
  });

  test("reports an untransformed label", () => {
    const dir = site(`<p><strong>Errors:</strong></p>`);
    const problems = checkReference(dir);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("label not transformed: Errors");
  });

  test("reports a Parameters item outside a row", () => {
    const dir = site(
      label("Parameters") +
        `<ul>${row("from", "string")}<li><code>to</code> (string), later:</li></ul>`,
    );
    const problems = checkReference(dir);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("parameter not in a row: to (string)");
    expect(problems[0]).toStartWith(`/${PATH}: `);
  });

  test("checks nested Parameters lists", () => {
    const dir = site(
      label("Parameters") +
        `<ul>${row(
          "options",
          "object",
          `<ul>${row("cc", "string")}<li><code>bcc</code> (string), nested</li></ul>`,
        )}</ul>`,
    );
    const problems = checkReference(dir);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("parameter not in a row: bcc (string)");
  });

  test("does not check lists outside Parameters", () => {
    const dir = site(
      `${label("Returns")}<ul><li><code>x</code> (y), z</li></ul>`,
    );
    expect(checkReference(dir)).toEqual([]);
  });

  test("a Parameters label with only text owns no list after the next label", () => {
    const dir = site(
      `<p class="fl-label" data-label="Parameters">Parameters</p><p>one argument.</p>\n` +
        label("Behaviour") +
        `<ul><li>It is called once.</li></ul>`,
    );
    expect(checkReference(dir)).toEqual([]);
  });

  test("checks the list after a Parameters label with text", () => {
    const dir = site(
      `<p class="fl-label" data-label="Parameters">Parameters</p><p>an object:</p>\n` +
        `<ul><li><code>to</code> (string), later:</li></ul>`,
    );
    const problems = checkReference(dir);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("parameter not in a row: to (string)");
  });

  test("a Parameters label with only text at the end of the page never reaches the footer", () => {
    const dir = site(
      `<main id="content">${label("Parameters")}<p>none.</p></main>` +
        `<footer><ul><li><a href="/">Home</a></li></ul></footer>`,
    );
    expect(checkReference(dir)).toEqual([]);
  });

  test("a problem line is one line, whatever the item's text", () => {
    const dir = site(
      label("Parameters") +
        `<ul><li>first line\n::error::second line\n  third</li></ul>`,
    );
    const problems = checkReference(dir);
    expect(problems).toEqual([
      `/${PATH}: parameter not in a row: first line ::error::second line third`,
    ]);
  });

  test("reports a row head without a name or type", () => {
    const dir = site(
      label("Parameters") +
        `<ul><li class="fl-row"><span class="fl-row-head"><code class="fl-name">a</code></span></li></ul>`,
    );
    const problems = checkReference(dir);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("row without a type: a");
  });

  test("accepts definition rows outside Parameters", () => {
    const dir = site(
      `${label("Errors")}<ul><li class="fl-row fl-def"><span class="fl-row-head"><code>Invalid</code></span>bad input.</li></ul>`,
    );
    expect(checkReference(dir)).toEqual([]);
  });

  test("reports a definition row in a Parameters list, nested lists included", () => {
    // a parameter whose type was dropped (`` `to`: the address ``) renders as a definition row
    const def = (term: string, rest: string) =>
      `<li class="fl-row fl-def"><span class="fl-row-head"><code>${term}</code></span>${rest}</li>`;
    const dir = site(
      label("Parameters") +
        `<ul>${def("to", "the address.")}${row(
          "options",
          "object",
          `<ul>${def("cc", "copies.")}</ul>`,
        )}</ul>`,
    );
    expect(checkReference(dir)).toEqual([
      `/${PATH}: definition row in a Parameters list: to`,
      `/${PATH}: definition row in a Parameters list: cc`,
    ]);
  });

  test("reads single-quoted and unquoted attributes (a minified build)", () => {
    const good = site(
      `<h2 class=fl-entry id=send><code>send</code></h2>` +
        `<p class=fl-label data-label=Parameters>Parameters</p>` +
        `<ul><li class='fl-row'><span class=fl-row-head><code class=fl-name>to</code><span class='fl-type'>string</span></span></li></ul>`,
    );
    expect(checkReference(good)).toEqual([]);
    const bad = site(
      `<p class=fl-label data-label=Parameters>Parameters</p>` +
        `<ul><li class=fl-row><span class=fl-row-head><code class=fl-name>to</code></span></li><li><code>cc</code> (string)</li></ul>`,
    );
    expect(checkReference(bad)).toEqual([
      `/${PATH}: row without a type: to`,
      `/${PATH}: parameter not in a row: cc (string)`,
    ]);
  });

  test("reports a row that does not open with a fl-row-head, wherever it is", () => {
    const dir = site(
      label("Parameters") +
        `<ul><li class="fl-row"><code class="fl-name">to</code> <span class="fl-type">string</span></li></ul>` +
        label("Errors") +
        `<ul><li class="fl-row fl-def"><code>Invalid</code>: bad input.</li></ul>`,
    );
    expect(checkReference(dir)).toEqual([
      `/${PATH}: row without a fl-row-head: to string`,
      `/${PATH}: row without a fl-row-head: Invalid: bad input.`,
    ]);
  });

  test("a row's name and type must be in its head", () => {
    const dir = site(
      label("Parameters") +
        `<ul><li class="fl-row"><span class="fl-row-head"><code class="fl-name">to</code></span><span class="fl-type">string</span></li></ul>`,
    );
    expect(checkReference(dir)).toEqual([`/${PATH}: row without a type: to`]);
  });

  test("reports a site with no reference pages", () => {
    const dir = fixture({ "index.html": page("home") });
    expect(checkReference(dir)).toEqual(["no reference pages"]);
  });
});

describe("check-reference command", () => {
  const run = (...args: string[]) => {
    const proc = Bun.spawnSync(
      ["bun", join(import.meta.dir, "check-reference.ts"), ...args],
      { stdout: "pipe", stderr: "pipe" },
    );
    return {
      code: proc.exitCode,
      out: proc.stdout.toString(),
      err: proc.stderr.toString(),
    };
  };

  test("fails a site with no reference pages", () => {
    const dir = fixture({ "index.html": page("home") });
    expect(run(dir)).toEqual({ code: 1, out: "no reference pages\n", err: "" });
  });

  test("--skip-if-none passes a site with no reference pages, saying so", () => {
    const dir = fixture({ "index.html": page("home") });
    const skipped = {
      code: 0,
      out: "no reference pages: check skipped\n",
      err: "",
    };
    expect(run("--skip-if-none", dir)).toEqual(skipped);
    expect(run(dir, "--skip-if-none")).toEqual(skipped);
  });

  test("--skip-if-none still checks the reference pages there are", () => {
    const dir = site(`<p><strong>Errors:</strong></p>`);
    expect(run("--skip-if-none", dir)).toEqual({
      code: 1,
      out: `/${PATH}: label not transformed: Errors\n`,
      err: "",
    });
    expect(run("--skip-if-none", site(`<p>fine</p>`))).toEqual({
      code: 0,
      out: "",
      err: "",
    });
  });

  test("refuses an unknown option", () => {
    const dir = fixture({ "index.html": page("home") });
    const result = run("--skip", dir);
    expect(result.code).toBe(2);
    expect(result.err).toContain("usage:");
  });
});
