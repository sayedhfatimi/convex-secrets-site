// Checks the layout of the built API reference pages (`reference/**/index.html`): every entry
// heading (an h2 or h3 that is one code span and nothing else) carries `fl-entry`, no
// `**Label:**` paragraph is left untransformed, every `fl-row` opens with its `fl-row-head`, and
// every item in a Parameters list (nested lists included) is a `fl-row` with a name and a type in
// its head (a definition row, `fl-def`, is fine under other labels but not there). A Parameters
// list is the first list after the label, before the next label or heading, inside <main>.
// Attribute values may be double-quoted, single-quoted or unquoted.
//   bun scripts/check-reference.ts [--skip-if-none] public
// Exits non-zero and lists each problem as `/<page>: <message>`. A site with no reference pages
// fails with "no reference pages", unless --skip-if-none: then it passes, printing
// "no reference pages: check skipped".
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const HEADING = /<(h[23])\b([^>]*)>([\s\S]*?)<\/\1>/g;
const PLAIN_LABEL = /<p>\s*<strong>([^<]*?):\s*<\/strong>\s*<\/p>/g;
const PARAGRAPH = /<p\b([^>]*)>/g;
const ROW = /<li\b([^>]*)>/g;
const LIST_TOKEN = /<(\/?)(ul|li)\b([^>]*)>/g;
const ROW_END = /<li\b|<\/li>|<ul\b|<\/ul>/;
// what ends a label's section before its list opens: another label or a heading
const SECTION_END = /\bdata-label\s*=|<h[1-6]\b/;

function referencePages(root: string): string[] {
  const dir = join(root, "reference");
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((path) => path.split(/[\\/]/).pop() === "index.html")
    .map((path) => join(dir, path))
    .sort();
}

function decodeEntities(value: string): string {
  return value
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&#43;", "+")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&");
}

// one line, whitespace collapsed: a problem line printed in a GitHub workflow must never put
// a line of its own (one starting `::` is read as a workflow command) into the log
function text(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ""))
    .replace(/\s+/g, " ")
    .trim();
}

// an attribute's value, double-quoted, single-quoted or unquoted (as a minified build writes it)
function attribute(attrs: string, name: string): string | undefined {
  const value = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\`]+))`,
    "i",
  ).exec(attrs);
  return value ? (value[1] ?? value[2] ?? value[3]) : undefined;
}

const hasClass = (attrs: string, name: string): boolean =>
  (attribute(attrs, "class") ?? "").split(/\s+/).includes(name);

// a list item's own markup: from after its opening tag to the next list tag (a nested list's
// items are segments of their own)
function segmentAt(html: string, start: number, end = html.length): string {
  const rest = html.slice(start, end);
  const stop = rest.search(ROW_END);
  return stop < 0 ? rest : rest.slice(0, stop);
}

// what's inside the fl-row-head a row opens with (the templates always start a row with one:
// name, type, default and qualifier), or undefined when the row has none
function rowHead(segment: string): string | undefined {
  const open = /^\s*<span\b([^>]*)>/.exec(segment);
  if (!open || !hasClass(open[1] ?? "", "fl-row-head")) return undefined;
  const tags = /<(\/?)span\b[^>]*>/g;
  tags.lastIndex = open[0].length;
  let depth = 1;
  for (let tag = tags.exec(segment); tag; tag = tags.exec(segment)) {
    depth += tag[1] ? -1 : 1;
    if (depth === 0) return segment.slice(open[0].length, tag.index);
  }
  return undefined;
}

// the text of the first <code> in `html` with class `name`
function codeWithClass(html: string, name: string): string | undefined {
  for (const [, attrs = "", inner = ""] of html.matchAll(
    /<code\b([^>]*)>([\s\S]*?)<\/code>/g,
  ))
    if (hasClass(attrs, name)) return inner;
  return undefined;
}

const hasSpanWithClass = (html: string, name: string): boolean =>
  [...html.matchAll(/<span\b([^>]*)>/g)].some(([, attrs = ""]) =>
    hasClass(attrs, name),
  );

function checkPage(html: string): string[] {
  const problems: string[] = [];

  for (const [, , attrs = "", inner = ""] of html.matchAll(HEADING)) {
    if (hasClass(attrs, "fl-entry")) continue;
    // the templates mark a heading that is one code span and nothing else (a prose heading
    // that mentions code is not an entry); Hextra's anchor markup is not part of the title
    const title = inner
      .replace(/<span\b[^>]*><\/span>/g, "")
      .replace(/<a\b[^>]*\bsubheading-anchor\b[^>]*>[\s\S]*?<\/a>/g, "")
      .trim();
    const entry = title.match(/^<code>([^<]+)<\/code>$/);
    if (entry)
      problems.push(`entry heading without fl-entry: ${text(entry[1] ?? "")}`);
  }

  for (const match of html.matchAll(PLAIN_LABEL))
    problems.push(`label not transformed: ${text(match[1] ?? "")}`);

  for (const row of html.matchAll(ROW)) {
    if (!hasClass(row[1] ?? "", "fl-row")) continue;
    const segment = segmentAt(html, (row.index ?? 0) + row[0].length);
    if (rowHead(segment) === undefined)
      problems.push(`row without a fl-row-head: ${text(segment).slice(0, 80)}`);
  }

  for (const label of html.matchAll(PARAGRAPH)) {
    if (attribute(label[1] ?? "", "data-label") !== "Parameters") continue;
    let depth = 0;
    const from = (label.index ?? 0) + label[0].length;
    // the page's content ends at </main>: the footer's lists are never a Parameters list
    const main = html.indexOf("</main>", from);
    const body = html.slice(from, main < 0 ? undefined : main);
    // a Parameters label with only text (no list of its own) owns no list further down
    const list = body.search(/<ul\b/);
    if (list < 0 || SECTION_END.test(body.slice(0, list))) continue;
    for (const tok of body.matchAll(LIST_TOKEN)) {
      const [, closing, tag, attrs = ""] = tok;
      if (tag === "ul") {
        depth += closing ? -1 : 1;
        if (depth === 0) break;
        continue;
      }
      if (closing || depth === 0) continue;
      const start = from + (tok.index ?? 0) + tok[0].length;
      const segment = segmentAt(html, start, from + body.length);
      if (!hasClass(attrs, "fl-row")) {
        problems.push(`parameter not in a row: ${text(segment).slice(0, 80)}`);
      } else if (hasClass(attrs, "fl-def")) {
        // a parameter whose type was dropped (`` `to`: the address ``) is a definition row
        const term = segment.match(/<code\b[^>]*>([\s\S]*?)<\/code>/)?.[1];
        problems.push(
          `definition row in a Parameters list: ${text(term ?? segment).slice(0, 80)}`,
        );
      } else {
        // a row without a head is reported above
        const head = rowHead(segment);
        if (head === undefined) continue;
        const name = codeWithClass(head, "fl-name");
        if (name === undefined)
          problems.push(`row without a name: ${text(segment).slice(0, 80)}`);
        else if (!hasSpanWithClass(head, "fl-type"))
          problems.push(`row without a type: ${text(name)}`);
      }
    }
  }
  return problems;
}

const NO_PAGES = "no reference pages";

export function checkReference(root: string): string[] {
  const pages = referencePages(root);
  if (pages.length === 0) return [NO_PAGES];
  return pages.flatMap((file) => {
    const pagePath = `/${relative(root, file).split("\\").join("/")}`;
    return checkPage(readFileSync(file, "utf8")).map(
      (message) => `${pagePath}: ${message}`,
    );
  });
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const skipIfNone = args.includes("--skip-if-none");
  const rest = args.filter((arg) => arg !== "--skip-if-none");
  const root = rest[0];
  if (rest.length !== 1 || !root || root.startsWith("-") || !existsSync(root)) {
    console.error(
      "usage: bun scripts/check-reference.ts [--skip-if-none] <built site dir>",
    );
    process.exit(2);
  }
  const problems = checkReference(root);
  // --skip-if-none (previews of a ref without reference pages, such as a docs-less branch): no
  // reference to check
  if (skipIfNone && problems.length === 1 && problems[0] === NO_PAGES) {
    console.log(`${NO_PAGES}: check skipped`);
    process.exit(0);
  }
  for (const line of problems) console.log(line);
  process.exit(problems.length > 0 ? 1 : 0);
}
