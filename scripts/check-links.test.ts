import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkReference } from "./check-reference";

const root = join(import.meta.dir, "..");
const temps: string[] = [];
afterAll(() => {
  for (const dir of temps) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "fl-site-test-"));
  temps.push(dir);
  return dir;
}

/** Writes `files` (path → contents) under a fresh temp dir and returns the dir. */
function fixture(files: Record<string, string>): string {
  const dir = tempDir();
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), contents);
  }
  return dir;
}

function checkLinks(dir: string) {
  const run = Bun.spawnSync(["bun", "scripts/check-links.ts", dir], {
    cwd: root,
  });
  return {
    code: run.exitCode,
    out: run.stdout.toString() + run.stderr.toString(),
  };
}

const page = (body: string) =>
  `<!doctype html><html><body>${body}</body></html>`;

describe("check-links", () => {
  test("reports a missing page", () => {
    const dir = fixture({
      "index.html": page(
        `<a href="/guides/">ok</a><a href="/nope/">missing</a><img src="/img/gone.png">`,
      ),
      "guides/index.html": page("guides"),
    });
    const { code, out } = checkLinks(dir);
    expect(code).not.toBe(0);
    expect(out).toContain("/nope/");
    expect(out).toContain("/img/gone.png");
    expect(out).not.toContain(`"/guides/"`);
  });

  test("reports a missing fragment", () => {
    const dir = fixture({
      "index.html": page(
        `<a href="/a/#here">ok</a><a href="/a/#gone">missing</a><a href="#top">self</a>`,
      ),
      "a/index.html": page(`<h2 id="here">Here</h2>`),
    });
    const { code, out } = checkLinks(dir);
    expect(code).not.toBe(0);
    expect(out).toContain("/a/#gone");
    expect(out).toContain("#top");
    expect(out).not.toContain("/a/#here");
  });

  test("accepts trailing-slash folders", () => {
    const dir = fixture({
      "index.html": page(
        `<a href="/a/">slash</a><a href="/a">bare</a><a href="a/b/">relative</a>`,
      ),
      "a/index.html": page(`<a href="../">up</a><a href="b/#x">down</a>`),
      "a/b/index.html": page(`<p id="x">x</p>`),
    });
    const { code, out } = checkLinks(dir);
    expect(out).toStartWith("ok:");
    expect(code).toBe(0);
  });

  test("ignores external links", () => {
    const dir = fixture({
      "index.html": page(
        `<a href="https://example.com/nope/">a</a><a href="http://example.com">b</a>` +
          `<a href="mailto:x@example.com">c</a><script src="//cdn.example.com/x.js"></script>`,
      ),
    });
    const { code, out } = checkLinks(dir);
    expect(out).toStartWith("ok:");
    expect(code).toBe(0);
  });
});

const SITE_FILES = [
  "hugo.toml",
  "nav.json",
  "layouts",
  "scripts",
  "themes",
  "home",
  "assets",
  "static",
];

/**
 * The convex-fleet commit the reference layout tests build from GitHub: the core PR's merged
 * commit on `main`, the one tagged `v0.1.0`. A SHA, not a branch or tag, so the pinned counts
 * don't move when `main` does.
 */
const CONTENT_REF = "c8db1d515ca2bf2334b73a828c474fb1fedc0d59";

/**
 * Runs scripts/build.sh in a temp copy of the site, so the repo's own src/, content/, public/,
 * static/brand/ and data/ are never touched. `files` (path → contents) are written into the copy
 * before the build, over the site's own. Returns the copy's dir with the build's output.
 */
function build(
  env: Record<string, string>,
  files: Record<string, string> = {},
) {
  const site = tempDir();
  for (const name of SITE_FILES) {
    if (existsSync(join(root, name))) {
      cpSync(join(root, name), join(site, name), { recursive: true });
    }
  }
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(site, path)), { recursive: true });
    writeFileSync(join(site, path), contents);
  }
  const pinned = join(root, ".bin/hugo");
  const run = Bun.spawnSync([join(site, "scripts/build.sh")], {
    cwd: site,
    env: {
      ...process.env,
      ...(existsSync(pinned) ? { HUGO: pinned } : {}),
      ...env,
    },
  });
  return {
    code: run.exitCode,
    out: run.stdout.toString() + run.stderr.toString(),
    site,
  };
}

describe("build", () => {
  test(
    "renders a docs tree: links that leave docs/ point at GitHub at the ref, the rest stay on the site",
    () => {
      const repo = fixtureRepo({
        "docs/the-sweep.md": [
          "# Grants",
          "",
          "A grant lends a role for a while.",
          "",
          "## Time limits",
          "",
          "Every grant ends.",
          "",
        ].join("\n"),
        "docs/get-started/README.md": "# Get started\n\nInstall, then check.\n",
        // convex-fleet has no nested page outside reference/, so the nested page is a reference one
        "docs/reference/mounting.md": [
          "# Mounting",
          "",
          "The code is [`x.ts`](../../example/convex/x.ts). Install as in [the README](../../README.md#install); see [the changelog](../../CHANGELOG.md), [time limits](../the-sweep.md#time-limits), [the section](README.md) and [`require`](../reference/resources.md#require).",
          "",
        ].join("\n"),
        "docs/reference/README.md": "# API reference\n\nThe exports.\n",
        "docs/reference/resources.md": [
          "# Checks",
          "",
          "## `require`",
          "",
          "**Parameters:**",
          "",
          "- `ctx` (`QueryCtx`), required. The function's context.",
          "",
          "**Returns:** `Promise<void>`.",
          "",
        ].join("\n"),
      });
      const { code, out, site } = build({
        FL_REF: "main",
        FL_REPO: repo,
        HUGO_CF_BEACON_TOKEN: "",
      });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const pub = (path: string) =>
        readFileSync(join(site, "public", path), "utf8");

      // the footer: the release these docs are for, and the commits they were built from
      const footer = `<a href="https://github.com/sayedhfatimi/convex-fleet/tree/main" target="_blank" rel="noreferrer">Docs for v9.9.9</a>`;
      const home = pub("index.html");
      expect(home).toContain(
        `<meta property="og:image" content="https://convex-fleet.dev/brand/convex-fleet-og-light.png">`,
      );
      expect(home).not.toContain("cloudflareinsights");
      expect(home).toContain(footer);
      expect(home).toContain("site <code>unknown</code>"); // a temp copy isn't a checkout
      expect(home).toContain("A Valeon project");

      const check = pub("reference/mounting/index.html");
      expect(check).toContain(
        `href="https://github.com/sayedhfatimi/convex-fleet/blob/main/example/convex/x.ts"`,
      );
      expect(check).toContain(
        `href="https://github.com/sayedhfatimi/convex-fleet/blob/main/README.md#install"`,
      );
      expect(check).toContain(
        `href="https://github.com/sayedhfatimi/convex-fleet/blob/main/CHANGELOG.md"`,
      );
      expect(check).toContain(`href="/the-sweep/#time-limits"`);
      // README.md is its section; the reference sidebar links /reference/ too, so match the prose link
      expect(check).toContain(`<a href="/reference/">the section</a>`);
      expect(check).toContain(`href="/reference/resources/#require"`);
      expect(check).toContain("<title>Mounting – convex-fleet</title>");
      expect(check).toContain(
        `<meta property="og:image" content="https://convex-fleet.dev/brand/convex-fleet-og-light.png">`,
      );
      expect(check).toContain(footer);
      expect(check).toContain(
        "https://github.com/sayedhfatimi/convex-fleet/edit/main/docs/reference/mounting.md",
      );

      expect(pub("get-started/index.html")).toContain(
        "https://github.com/sayedhfatimi/convex-fleet/edit/main/docs/get-started/README.md",
      );
      expect(pub("the-sweep/index.html")).toContain(
        "https://github.com/sayedhfatimi/convex-fleet/edit/main/docs/the-sweep.md",
      );
      const checks = pub("reference/resources/index.html");
      expect(checks).toContain(
        "https://github.com/sayedhfatimi/convex-fleet/edit/main/docs/reference/resources.md",
      );
      expect(checks).toContain(
        `<code class="fl-name">ctx</code><span class="fl-type">QueryCtx</span><span class="fl-qual fl-required">required</span>`,
      );
      expect(checkReference(join(site, "public"))).toEqual([]);

      expect(pub("changelog/index.html")).toContain(
        "<title>Changelog – convex-fleet</title>",
      );

      const data = JSON.parse(
        readFileSync(join(site, "data/build.json"), "utf8"),
      );
      expect(data).toMatchObject({
        ref: "main",
        version: "9.9.9",
        siteCommit: "unknown",
      });
      expect(data.commit).toMatch(/^[0-9a-f]{40}$/);
      expect(data.builtAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      // what deploy.yml compares with the live site, and the Workers headers file
      expect(pub("version.txt")).toBe("9.9.9\n");
      const headers = pub("_headers");
      expect(headers).toContain(
        "/*.md\n  Content-Type: text/plain; charset=utf-8\n",
      );
      expect(headers).toContain(
        "/llms*.txt\n  Content-Type: text/plain; charset=utf-8\n",
      );
      expect(headers).not.toContain("X-Robots-Tag");
    },
    { timeout: 60_000 },
  );

  test(
    "a docs page missing from nav.json fails the build",
    () => {
      const repo = fixtureRepo({
        "docs/the-sweep.md": "# Grants\n",
        "docs/not-in-nav.md": "# Not in nav\n",
      });
      const { code, out } = build({ FL_REF: "main", FL_REPO: repo });
      expect(code).not.toBe(0);
      expect(out).toContain("docs/not-in-nav.md");
    },
    { timeout: 60_000 },
  );

  test(
    "HTML comment lines in the docs stay out of the site, except inside code blocks",
    () => {
      const repo = fixtureRepo({
        "docs/the-sweep.md": [
          "# Grants",
          "",
          "<!-- sample: condensed -->",
          "```ts",
          "const x = 1;",
          "```",
          "",
          "```html",
          "<!-- kept: inside a code block -->",
          "```",
          "",
        ].join("\n"),
      });
      const { code, out, site } = build({ FL_REF: "main", FL_REPO: repo });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const grants = readFileSync(
        join(site, "public/the-sweep/index.html"),
        "utf8",
      );
      expect(grants).not.toContain("sample: condensed");
      expect(grants).toContain("kept: inside a code block");
    },
    { timeout: 60_000 },
  );
});

/**
 * convex-fleet's reference at CONTENT_REF, page by page: entry headings (h2 and h3), labels,
 * parameter rows (a name and a type), definition rows, pulled-up defaults, and the search
 * index's fragments (one per entry, plus the page's own).
 */
const PINNED: Record<
  string,
  {
    entries: number;
    labels: number;
    params: number;
    defs: number;
    defaults: number;
    search: number;
  }
> = {
  "fleet-client": {
    entries: 12,
    labels: 19,
    params: 10,
    defs: 16,
    defaults: 3,
    search: 13,
  },
  mounting: {
    entries: 2,
    labels: 4,
    params: 1,
    defs: 0,
    defaults: 0,
    search: 3,
  },
  resources: {
    entries: 8,
    labels: 43,
    params: 43,
    defs: 25,
    defaults: 2,
    search: 9,
  },
  register: {
    entries: 5,
    labels: 28,
    params: 25,
    defs: 10,
    defaults: 0,
    search: 6,
  },
  background: {
    entries: 4,
    labels: 20,
    params: 4,
    defs: 2,
    defaults: 0,
    search: 5,
  },
  adoption: {
    entries: 2,
    labels: 10,
    params: 10,
    defs: 7,
    defaults: 0,
    search: 3,
  },
  catalog: {
    entries: 4,
    labels: 20,
    params: 10,
    defs: 1,
    defaults: 1,
    search: 5,
  },
  hooks: {
    entries: 7,
    labels: 24,
    params: 12,
    defs: 1,
    defaults: 0,
    search: 8,
  },
  types: {
    entries: 67,
    labels: 9,
    params: 0,
    defs: 11,
    defaults: 0,
    search: 79,
  },
  testing: {
    entries: 11,
    labels: 10,
    params: 10,
    defs: 6,
    defaults: 3,
    search: 12,
  },
};

describe("reference layout", () => {
  let built: ReturnType<typeof build>;
  beforeAll(() => {
    built = build({ FL_REF: CONTENT_REF, HUGO_CF_BEACON_TOKEN: "" });
  }, 180_000);
  const pub = (path: string) =>
    readFileSync(join(built.site, "public", path), "utf8");

  test("reference pages render as parameter lists (pinned convex-fleet commit)", () => {
    expect(built.out).not.toContain("ERROR");
    expect(built.code).toBe(0);
    expect(checkReference(join(built.site, "public"))).toEqual([]);

    const index = readdirSync(join(built.site, "public")).find((name) =>
      /search-data.*\.json$/.test(name),
    );
    const search: Record<string, { data: Record<string, string> }> = JSON.parse(
      pub(index ?? "missing-search-index.json"),
    );

    // every count, page by page, so a change in the templates or the content shows up here
    const counted: Record<string, (typeof PINNED)[string]> = {};
    for (const name of Object.keys(PINNED)) {
      const html = pub(`reference/${name}/index.html`);
      const n = (re: RegExp) => (html.match(re) ?? []).length;
      counted[name] = {
        entries: n(/<h[23] [^>]*class="fl-entry"/g),
        labels: n(/<p class="fl-label"/g),
        params: n(/<li class="fl-row">/g),
        defs: n(/<li class="fl-row fl-def">/g),
        defaults: n(/<span class="fl-default">/g),
        search: Object.keys(search[`/reference/${name}/`]?.data ?? {}).length,
      };
    }
    expect(counted).toEqual(PINNED);
    const labels: Record<string, number> = {};
    for (const name of Object.keys(PINNED))
      for (const [, label = ""] of pub(`reference/${name}/index.html`).matchAll(
        /<p class="fl-label" data-label="([^"]*)"/g,
      ))
        labels[label] = (labels[label] ?? 0) + 1;
    expect(labels).toEqual({
      Parameters: 31,
      Returns: 30,
      Errors: 18,
      Behaviour: 26,
      Example: 28,
      "See also": 52,
      Fields: 2,
    });

    const resources = pub("reference/resources/index.html");
    expect(resources).toMatch(/<main id="content" class="[^"]*\bfl-ref\b/);
    // Hextra's attribute order: the search index splits pages on `<hN data-hextra-search-id="…"`
    expect(resources).toContain(
      `<h2 data-hextra-search-id="createserver" class="fl-entry">`,
    );
    // a linked type keeps its link; the <code> wrapper is dropped
    expect(resources).toContain(
      `<code class="fl-name">input</code><span class="fl-type"><a href="/reference/types/#createserverinput">CreateServerInput</a></span><span class="fl-qual fl-required">required</span>`,
    );
    // a nested row under an object with a default
    expect(pub("reference/catalog/index.html")).toContain(
      `<code class="fl-name">input</code><span class="fl-type"><a href="/reference/types/#catalogquery">CatalogQuery</a></span><span class="fl-default">default <code>{}</code></span></span><ul>\n<li class="fl-row"><span class="fl-row-head"><code class="fl-name">account</code>`,
    );
    expect(resources).toContain(
      `<p class="fl-label" data-label="Returns">Returns</p><p><code>Promise&lt;string&gt;</code>`,
    );
    expect(resources).toContain(
      `<li class="fl-row fl-def"><span class="fl-row-head"><code>NO_FLEET_ID</code>`,
    );
    // a label with text of its own keeps it, before its list
    expect(pub("reference/mounting/index.html")).toContain(
      `<p class="fl-label" data-label="Parameters">Parameters</p><p>the second argument of <code>app.use</code>:</p>`,
    );

    // ", default X" becomes fl-default
    expect(pub("reference/fleet-client/index.html")).toContain(
      `<code class="fl-name">concurrency</code><span class="fl-type">number</span><span class="fl-default">default <code>4</code></span></span>The most provider calls`,
    );
    const testing = pub("reference/testing/index.html");
    expect(testing).toContain(
      `<code class="fl-name">name</code><span class="fl-type">string</span><span class="fl-default">default <code>&quot;fleet&quot;</code></span></span>`,
    );
    // an opening "Defaults to X." with no code is pulled up too, and the row keeps "optional"
    expect(resources).toContain(
      `<code class="fl-name">tenant</code><span class="fl-type">string</span><span class="fl-default">default the server&rsquo;s</span><span class="fl-qual">optional</span></span></li>`,
    );
    // a "by default" inside the prose stays there (the fixture test below covers "Defaults to"
    // after the opening sentence and before a link)
    const capabilities = testing.match(
      /<code class="fl-name">capabilities<\/code>[\s\S]*?<\/li>/,
    )?.[0];
    expect(capabilities).toContain(`<span class="fl-qual">optional</span>`);
    expect(capabilities).not.toContain("fl-default");
    expect(capabilities).toContain("by default everything");

    for (const path of ["servers/index.html", "get-started/index.html"]) {
      const html = pub(path);
      for (const name of ["fl-ref", "fl-entry", "fl-label", "fl-row"])
        expect(html).not.toContain(name);
    }

    // the landing page keeps its lists as written: no rows
    expect(pub("reference/index.html")).not.toContain("fl-row");

    // each entry's search fragment stops at its own end, never running on into the next
    // entry's name (what happens when the heading marker is missed)
    expect(
      search["/reference/resources/"]?.data["createserver#createServer"],
    ).toEndWith("See also: Servers, Regions and failover.");
    const runOn: string[] = [];
    for (const [url, { data }] of Object.entries(search)) {
      if (!url.startsWith("/reference/")) continue;
      const titles = Object.keys(data).map((key) => key.split("#")[1]);
      for (const [key, text] of Object.entries(data))
        if (titles.some((title) => title && text.endsWith(`\n${title}`)))
          runOn.push(`${url} ${key}`);
    }
    expect(runOn).toEqual([]);

    const md = pub("reference/resources/index.md");
    expect(md).toContain("**Parameters:**");
    expect(md).not.toContain(`class="fl-`); // the site's classes stay out of the markdown copy; prose may say "fl-"
  });

  /** The sidebar's `<ul>` whose class list has `cls`, nested lists and all. */
  function sidebarList(html: string, cls: string): string {
    const open = new RegExp(`<ul class="[^"]*(?:^|\\s)${cls}(?:\\s|")`).exec(
      html,
    );
    if (!open) return "";
    const tags = /<ul[\s>]|<\/ul>/g;
    tags.lastIndex = open.index + 1;
    let depth = 1;
    for (let tag = tags.exec(html); tag; tag = tags.exec(html)) {
      depth += tag[0] === "</ul>" ? -1 : 1;
      if (depth === 0) return html.slice(open.index, tag.index + 5);
    }
    return "";
  }
  /** The opening `<a …>` tag that links to `href`. */
  const anchor = (html: string, href: string) =>
    new RegExp(`<a\\s[^>]*href="${href}"[^>]*>`).exec(html)?.[0] ?? "";

  test("the reference has its own sidebar; the docs sidebar links to it once (pinned convex-fleet commit)", () => {
    const resources = pub("reference/resources/index.html");
    const desktop = sidebarList(resources, "hx:max-md:hidden");
    expect(desktop).toMatch(/^<ul class="[^"]*\bfl-ref-side\b/);
    expect(desktop).toMatch(
      /href="\/get-started\/"[^>]*>\s*<span[^>]*>‹ Docs</,
    );
    expect(desktop).toContain("API reference");
    expect(resources).toContain("fl-ref-back");
    expect(desktop).toMatch(
      /href="\/reference\/"[^>]*>\s*<span[^>]*>Overview</,
    );
    // Overview, then the 10 pages in nav.json order, and nothing else
    const pages = [
      "fleet-client",
      "mounting",
      "resources",
      "register",
      "background",
      "adoption",
      "catalog",
      "hooks",
      "types",
      "testing",
    ];
    const at = pages.map((name) =>
      desktop.indexOf(`href="/reference/${name}/"`),
    );
    expect(at.every((i) => i > 0)).toBe(true);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect([...desktop.matchAll(/href="(\/[^"]*)"/g)].map((m) => m[1])).toEqual(
      [
        "/get-started/",
        "/reference/",
        ...pages.map((name) => `/reference/${name}/`),
      ],
    );
    expect(desktop).toMatch(
      /href="#createserver"[^>]*>\s*<code>createServer<\/code>/,
    );
    expect(desktop).toMatch(
      /href="#unprotect"[^>]*>\s*<code>unprotect<\/code>/,
    );
    expect(desktop).toMatch(/<ul class="fl-ref-entries">/);
    expect(anchor(desktop, "#createserver")).toContain("fl-ref-entry");
    // this page's entries are all level 2: no sub-entries
    expect(desktop).not.toContain("fl-ref-entry-sub");
    expect(anchor(desktop, "/reference/resources/")).toContain(
      "hextra-sidebar-active-item",
    );
    expect(anchor(desktop, "/reference/fleet-client/")).not.toContain(
      "hextra-sidebar-active-item",
    );

    // the page with the most entries lists every one of them; its entries are level 3, under
    // headings that are not entries
    const types = sidebarList(
      pub("reference/types/index.html"),
      "hx:max-md:hidden",
    );
    expect(types.match(/class="[^"]*\bfl-ref-entry\b/g)).toHaveLength(67);
    expect(types.match(/class="[^"]*\bfl-ref-entry-sub\b/g)).toHaveLength(67);
    expect(types).toMatch(
      /href="#resourceinfo"[^>]*>\s*<code>ResourceInfo<\/code>/,
    );
    // one entry per export and option of the Fleet client
    const client = sidebarList(
      pub("reference/fleet-client/index.html"),
      "hx:max-md:hidden",
    );
    expect(client.match(/class="[^"]*\bfl-ref-entry\b/g)).toHaveLength(12);
    expect(client).toMatch(
      /href="#optionsfleetid"[^>]*>\s*<code>options\.fleetId<\/code>/,
    );

    const mobile = sidebarList(resources, "hx:md:hidden");
    expect(mobile).toMatch(/^<ul class="[^"]*\bfl-ref-side\b/);
    for (const link of ["/get-started/", "/reference/", "/changelog/"])
      expect(mobile).toContain(`href="${link}"`);
    // S4: convex-fleet has no guides
    expect(mobile).not.toContain(`href="/guides/"`);
    expect(mobile).toMatch(
      /href="#createserver"[^>]*>\s*<code>createServer<\/code>/,
    );

    const docs = sidebarList(pub("servers/index.html"), "hx:max-md:hidden");
    expect(docs).not.toContain("fl-ref-side");
    expect(docs.split(`href="/reference/"`)).toHaveLength(2);
    expect(docs).not.toContain(`href="/reference/resources/"`);
    const ref = docs.indexOf(`href="/reference/"`);
    const item = docs.slice(
      docs.lastIndexOf("<li", ref),
      docs.indexOf("</li>", ref),
    );
    expect(item).toContain("API reference");
    expect(item).not.toContain("hextra-sidebar-collapsible-button");
    expect(docs).toContain(`href="/servers/"`);
    expect(docs).toContain(`href="/verified-live/"`);
    expect(docs).toContain(`href="/providers/"`);
  });

  test("the real homepage and llms.txt: every link resolves, with the live demo and npm links (pinned convex-fleet commit)", () => {
    const links = checkLinks(join(built.site, "public"));
    expect(links.out).toStartWith("ok:");
    expect(links.code).toBe(0);

    // The hero links the live demo and the install command links the npm page; no guides; and,
    // now the live tests have passed (verified-live.md), the badge says so and links the evidence
    const home = pub("index.html");
    expect(home).toContain(`href="https://demo.convex-fleet.dev"`);
    expect(home).toContain(
      `href="https://www.npmjs.com/package/@sayedhfatimi/convex-fleet"`,
    );
    expect(home).not.toMatch(/href="[^"]*\/guides[/"]/);
    expect(home).toMatch(
      /<a href="\/verified-live\/"[^>]*>\s*Released and tested live on Hetzner, AWS, GCP, Vultr, Linode and DigitalOcean\u00a0→/,
    );
    // the status is the providers page's (supported, each capability marked by what its live test
    // proved), never a blanket claim that everything was proven live
    expect(home).toContain(
      '<a href="/providers/#capabilities-by-provider">Providers</a>',
    );
    expect(home).not.toMatch(/experimental|verified live|\bproven\b/i);
    // one product built on convex-fleet: a card linking FleetDeck's repo, in a new tab
    expect(home).toMatch(
      /<a\s+href="https:\/\/github\.com\/sayedhfatimi\/fleetdeck"\s+target="_blank" rel="noreferrer"[\s\S]*?<span>FleetDeck<\/span>/,
    );

    // the agent block names this package and an example markdown copy that is built
    const llms = pub("llms.txt");
    expect(llms).toContain("`@sayedhfatimi/convex-fleet`");
    expect(llms).toContain("`Fleet`");
    expect(llms).toContain("`envCredentials`");
    expect(llms).toContain("`@sayedhfatimi/convex-fleet/test`");
    expect(llms).toContain(
      "https://convex-fleet.dev/reference/resources/index.md",
    );
    expect(
      existsSync(join(built.site, "public/reference/resources/index.md")),
    ).toBe(true);
    // every top-level page sorts before the first section after Get started: one Docs group
    expect(llms.match(/^## Docs$/gm)).toHaveLength(1);
    expect(llms).not.toContain("## Guides");
    // nothing of the sibling sites' agent blocks
    for (const name of [
      "defineAccess",
      "Email",
      "sign-in adapter",
      "Objects",
      "uploadTo",
      "useUpload",
      "/react",
    ])
      expect(llms).not.toContain(name);
  });

  test(
    'a decimal default stays whole; a later or linked "Defaults to" stays in the prose; an unclosed paren never makes a row',
    () => {
      const repo = fixtureRepo({
        "docs/reference/README.md": "# API reference\n\nThe exports.\n",
        "docs/reference/resources.md": [
          "# Checks",
          "",
          "## `require`",
          "",
          "**Parameters:**",
          "",
          "- `factor` (`number`), default 1.5. How much to back off.",
          "- `ratio` (number), optional. Defaults to 0.25. The share kept.",
          "- `ttl` (number), optional. How long it lasts. Defaults to the account's.",
          "- `link` (string), optional. Defaults to the [account's](types.md) value.",
          "",
          "## `can`",
          "",
          "**Notes:**",
          "",
          "- `mode` (see below",
          "",
          "Prose after the list ends here).",
          "",
        ].join("\n"),
      });
      const { code, out, site } = build({ FL_REF: "main", FL_REPO: repo });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const checks = readFileSync(
        join(site, "public/reference/resources/index.html"),
        "utf8",
      );
      expect(checks).toContain(
        `<code class="fl-name">factor</code><span class="fl-type">number</span><span class="fl-default">default 1.5</span></span>How much to back off.`,
      );
      expect(checks).toContain(
        `<code class="fl-name">ratio</code><span class="fl-type">number</span><span class="fl-default">default 0.25</span><span class="fl-qual">optional</span></span>The share kept.`,
      );
      // "Defaults to" pulls up only as a row's opening sentence, and never across a tag
      for (const name of ["ttl", "link"]) {
        const row = checks.match(
          new RegExp(`<code class="fl-name">${name}</code>[\\s\\S]*?</li>`),
        )?.[0];
        expect(row).toContain(`<span class="fl-qual">optional</span>`);
        expect(row).not.toContain("fl-default");
        expect(row).toContain("Defaults to the");
      }
      expect(checks).toContain("<li><code>mode</code> (see below</li>");
      expect(checks).not.toContain(`<code class="fl-name">mode</code>`);
    },
    { timeout: 60_000 },
  );

  test(
    "an entry name with < is escaped once in the reference sidebar",
    () => {
      const repo = fixtureRepo({
        "docs/reference/README.md": "# API reference\n\nThe exports.\n",
        "docs/reference/types.md": [
          "# Policy",
          "",
          "## `Result<T>`",
          "",
          "A result.",
          "",
          "### `Page<Item & Meta>`",
          "",
          "A page.",
          "",
        ].join("\n"),
      });
      const { code, out, site } = build({ FL_REF: "main", FL_REPO: repo });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      expect(checkReference(join(site, "public"))).toEqual([]);
      const policy = readFileSync(
        join(site, "public/reference/types/index.html"),
        "utf8",
      );
      const desktop = sidebarList(policy, "hx:max-md:hidden");
      for (const [name, html] of [
        ["Result<T>", "Result&lt;T&gt;"],
        ["Page<Item & Meta>", "Page&lt;Item &amp; Meta&gt;"],
      ]) {
        const id = new RegExp(
          `<h[23] data-hextra-search-id="([^"]+)" class="fl-entry"><code>${html}</code>`,
        ).exec(policy)?.[1];
        expect(id).toBeDefined();
        expect(desktop).toMatch(
          new RegExp(`href="#${id}"[^>]*>\\s*<code>${html}</code></a>`),
        );
        expect(desktop).not.toContain(`<code>${name}</code>`);
      }
      expect(desktop).not.toContain("&amp;lt;");
      expect(desktop).not.toContain("&amp;amp;");
      // a level-3 entry is a sub-entry
      const sub = /<h3 data-hextra-search-id="([^"]+)" class="fl-entry">/.exec(
        policy,
      )?.[1];
      expect(anchor(desktop, `#${sub}`)).toContain("fl-ref-entry-sub");
    },
    { timeout: 60_000 },
  );
});

describe("descriptions", () => {
  test(
    "each page's description is its first paragraph's opening sentences as plain text, never its heading or a table",
    () => {
      const long = `${"A sentence that goes on and on ".repeat(10)}until it ends.`;
      const repo = fixtureRepo({
        "docs/the-sweep.md": [
          "# Grants",
          "",
          "This page covers [grants](reference/grants.md#grant) and `openGrant`. It is **short**.",
          "",
          "A second paragraph, never in the description.",
          "",
        ].join("\n"),
        "docs/providers/README.md": [
          "# Capabilities",
          "",
          "This page compares what the three adapters support.",
          "",
          "| | Clerk | WorkOS |",
          "| --- | --- | --- |",
          "| Organizations | yes | yes |",
          "",
        ].join("\n"),
        "docs/boot-scripts.md": [
          "# Clerk set-up",
          "",
          "<!-- sample: condensed -->",
          "1. **Identity.** A list item.",
          "",
          "```ts",
          "const notProse = 1;",
          "```",
          "",
          "After the list, the prose.",
          "",
        ].join("\n"),
        "docs/usage.md": `# Staff reach\n\n${long}\n`,
      });
      const { code, out, site } = build({ FL_REF: "main", FL_REPO: repo });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const description = (path: string) =>
        readFileSync(join(site, "public", path, "index.html"), "utf8").match(
          /<meta name="description" content="([^"]*)"/,
        )?.[1];

      expect(description("the-sweep")).toBe(
        "This page covers grants and openGrant. It is short.",
      );
      expect(description("the-sweep")).not.toStartWith("Grants This");
      expect(description("providers")).toBe(
        "This page compares what the three adapters support.",
      );
      expect(description("boot-scripts")).toBe("After the list, the prose.");
      const cut = description("usage") ?? "";
      expect(cut).toEndWith("…");
      expect(cut.length).toBeLessThanOrEqual(200);
      expect(description("changelog")).toBe(
        "Every convex-fleet release and what changed.",
      );
    },
    { timeout: 60_000 },
  );
});

describe("analytics", () => {
  test(
    "the Cloudflare beacon is on the page only when HUGO_CF_BEACON_TOKEN is set, without integrity=",
    () => {
      const repo = fixtureRepo({
        "docs/the-sweep.md": "# Grants\n",
      });
      const { code, out, site } = build({
        FL_REF: "main",
        FL_REPO: repo,
        HUGO_CF_BEACON_TOKEN: "t0ken",
      });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const grants = readFileSync(
        join(site, "public/the-sweep/index.html"),
        "utf8",
      );
      expect(grants).toContain(
        `<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "t0ken"}'></script>`,
      );
      const beacon = grants.match(/<script[^>]*cloudflareinsights[^>]*>/g);
      expect(beacon).toHaveLength(1);
      expect(beacon?.[0]).not.toContain("integrity=");
    },
    { timeout: 60_000 },
  );
});

describe("pages for AI coding assistants", () => {
  test(
    "llms.txt lists every page, llms-full.txt has them all in nav order, and each page has an index.md with absolute links",
    () => {
      const repo = fixtureRepo({
        "docs/the-sweep.md":
          "# Grants\n\nA grant lends a role for a while. More text.\n\n## Time limits\n\nEvery grant ends.\n",
        "docs/get-started/README.md": "# Get started\n\nInstall, then check.\n",
        "docs/reference/README.md": "# API reference\n\nThe exports.\n",
        "docs/reference/mounting.md": [
          "# First check",
          "",
          "A check asks one question. Then it answers.",
          "",
          "Code is [`firstCheck.ts`](../../example/convex/firstCheck.ts); see [Time limits](../the-sweep.md#time-limits), [the section](README.md) and [the top](#top).",
          "",
          "```ts",
          "const kept = list[0](../not-a-link.md);",
          "```",
          "",
        ].join("\n"),
      });
      const { code, out, site } = build({ FL_REF: "main", FL_REPO: repo });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const pub = (path: string) =>
        readFileSync(join(site, "public", path), "utf8");

      // llms.txt: title, summary, then one entry per page
      const llms = pub("llms.txt");
      const lines = llms.split("\n");
      expect(lines[0]).toBe("# convex-fleet");
      expect(lines[2]).toStartWith("> Servers for Convex, any cloud.");
      const entries = lines.filter((line) => line.startsWith("- ["));
      const pages = [
        "get-started",
        "the-sweep",
        "reference",
        "reference/mounting",
        "changelog",
      ];
      expect(entries).toHaveLength(pages.length);
      // the title is nav.json's, not the page's own heading
      expect(llms).toContain(
        "- [Mounting](https://convex-fleet.dev/reference/mounting/index.md): A check asks one question.",
      );
      expect(llms).toContain("\n## Get started\n");
      // every top-level page sorts before the first section after Get started: one Docs group
      expect(llms.match(/^## Docs$/gm)).toHaveLength(1);
      expect(llms).toContain("\n## API reference\n");
      // every entry's markdown copy is a built file; the homepage is not listed
      for (const entry of entries) {
        const url = entry.match(
          /\]\(https:\/\/convex-fleet\.dev\/([^)]*)\)/,
        )?.[1];
        expect(existsSync(join(site, "public", url ?? "missing"))).toBe(true);
      }
      expect(existsSync(join(site, "public/index.md"))).toBe(false);

      // llms-full.txt: every title, in nav order, no homepage shortcodes
      const full = pub("llms-full.txt");
      const at = [
        "Get started",
        "The sweep",
        "API reference",
        "Mounting",
        "Changelog",
      ].map((t) =>
        full.indexOf(`\ntitle: "${t}"\nurl: https://convex-fleet.dev/`),
      );
      expect(at.every((i) => i > 0)).toBe(true);
      expect(at).toEqual([...at].sort((a, b) => a - b));
      expect(full).not.toContain("{{<");
      expect(full).not.toContain("hextra/");

      // the markdown copy: absolute links, code blocks untouched, docs links point at pages
      const md = pub("reference/mounting/index.md");
      expect(md).toStartWith("# First check\n");
      expect(md.replace(/```[\s\S]*?```/g, "")).not.toMatch(
        /\]\((?!https?:\/\/)[^)#][^)]*\)/,
      );
      expect(md).toContain(
        "](https://github.com/sayedhfatimi/convex-fleet/blob/main/example/convex/firstCheck.ts)",
      );
      expect(md).toContain(
        "](https://convex-fleet.dev/the-sweep/#time-limits)",
      );
      expect(md).toContain("](https://convex-fleet.dev/reference/)");
      expect(md).toContain(
        "](https://convex-fleet.dev/reference/mounting/#top)",
      );
      expect(md).toContain("list[0](../not-a-link.md)");
      expect(full).toContain(
        "](https://convex-fleet.dev/the-sweep/#time-limits)",
      );

      // no feed (the fixture has no pages for the homepage's links, so check-links is not run here)
      expect(existsSync(join(site, "public/index.xml"))).toBe(false);
    },
    { timeout: 60_000 },
  );

  test(
    "every page links llms.txt and llms-full.txt (a head link and the footer), and the sitemap lists both",
    () => {
      const repo = fixtureRepo({
        "docs/the-sweep.md": "# Grants\n\nA grant lends a role.\n",
        "docs/get-started/README.md": "# Get started\n\nInstall, then check.\n",
        "docs/reference/mounting.md": "# Mounting\n\nThe component mounts.\n",
      });
      const { code, out, site } = build({ FL_REF: "main", FL_REPO: repo });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const pub = (path: string) =>
        readFileSync(join(site, "public", path), "utf8");

      // AI browsers open only addresses they have seen: the home page and an inner page both carry them
      for (const path of ["index.html", "reference/mounting/index.html"]) {
        const html = pub(path);
        const head = html.slice(0, html.indexOf("</head>"));
        expect(head).toContain(
          `<link rel="alternate" type="text/plain" href="/llms.txt" title="llms.txt">`,
        );
        const footer = html.slice(html.indexOf(`<div class="fl-footer">`));
        expect(footer).toContain(
          `For AI assistants: <a href="/llms.txt">llms.txt</a> · <a href="/llms-full.txt">llms-full.txt</a>`,
        );
      }

      // the sitemap: every page, plus the two text files
      const sitemap = pub("sitemap.xml");
      expect(sitemap).toContain(
        "<loc>https://convex-fleet.dev/reference/mounting/</loc>",
      );
      expect(sitemap).toContain("<loc>https://convex-fleet.dev/llms.txt</loc>");
      expect(sitemap).toContain(
        "<loc>https://convex-fleet.dev/llms-full.txt</loc>",
      );
      expect(sitemap.match(/<loc>[^<]*llms/g)).toHaveLength(2);
    },
    { timeout: 60_000 },
  );
});

describe("homepage use cases", () => {
  test(
    "a card links its page even when the page is missing, so check-links fails the build",
    () => {
      const repo = fixtureRepo({
        "docs/get-started/README.md": "# Get started\n\nInstall, then check.\n",
      });
      // a homepage of its own, so the test doesn't hang on the real homepage's copy
      const { code, out, site } = build(
        { FL_REF: "main", FL_REPO: repo },
        {
          "home/_index.md": [
            "---",
            'title: "convex-fleet"',
            "layout: hextra-home",
            "---",
            "",
            '{{< use-case title="Support access" link="/the-sweep/" >}}',
            "Staff borrow a role for a while.",
            "{{< /use-case >}}",
            "",
          ].join("\n"),
        },
      );
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);

      const home = readFileSync(join(site, "public/index.html"), "utf8");
      expect(home).toContain(`<a href="/the-sweep/">Support access</a>`);

      const links = checkLinks(join(site, "public"));
      expect(links.code).not.toBe(0);
      expect(links.out).toContain("/index.html: /the-sweep/");
    },
    { timeout: 60_000 },
  );
});

/** Runs git in `repo` as a throwaway identity; throws when git fails. */
function git(repo: string, ...args: string[]): string {
  const run = Bun.spawnSync(
    ["git", "-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
    { cwd: repo },
  );
  if (run.exitCode !== 0)
    throw new Error(`git ${args.join(" ")}: ${run.stderr.toString()}`);
  return run.stdout.toString();
}

/** A one-commit git repo (branch `main`) shaped like convex-fleet, plus `files`. */
function fixtureRepo(files: Record<string, string>, version = "9.9.9"): string {
  const repo = fixture({
    "package.json": `{ "version": "${version}" }\n`,
    "CHANGELOG.md": "# Changelog\n",
    ...files,
  });
  git(repo, "init", "--quiet", "--initial-branch=main");
  git(repo, "add", ".");
  git(repo, "commit", "--quiet", "-m", "fixture");
  return repo;
}

/** Commits `files` on a new branch `name` off main, then returns to main. */
function branchWith(repo: string, name: string, files: Record<string, string>) {
  git(repo, "checkout", "--quiet", "-b", name);
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), contents);
  }
  git(repo, "add", ".");
  git(repo, "commit", "--quiet", "-m", `on ${name}`);
  git(repo, "checkout", "--quiet", "main");
}

describe("production ref", () => {
  test(
    "refs/tags/v<version> builds the tag, never a branch of the same name; the site sees v<version>",
    () => {
      const repo = fixtureRepo(
        {
          "docs/the-sweep.md": "# Grants\n\nFrom the tag.\n",
        },
        "1.0.0",
      );
      git(repo, "tag", "-a", "v1.0.0", "-m", "v1.0.0");
      branchWith(repo, "v1.0.0", {
        "docs/the-sweep.md": "# Grants\n\nFrom the branch.\n",
        "package.json": `{ "version": "6.6.6" }\n`,
      });
      const { code, out, site } = build({
        FL_REF: "refs/tags/v1.0.0",
        FL_REPO: repo,
      });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const grants = readFileSync(
        join(site, "public/the-sweep/index.html"),
        "utf8",
      );
      expect(grants).toContain("From the tag.");
      expect(grants).not.toContain("From the branch.");
      const data = JSON.parse(
        readFileSync(join(site, "data/build.json"), "utf8"),
      );
      expect(data).toMatchObject({ ref: "v1.0.0", version: "1.0.0" });
      expect(readFileSync(join(site, "public/version.txt"), "utf8")).toBe(
        "1.0.0\n",
      );
      expect(grants).toContain(
        `<a href="https://github.com/sayedhfatimi/convex-fleet/tree/v1.0.0" target="_blank" rel="noreferrer">Docs for v1.0.0</a>`,
      );
    },
    { timeout: 60_000 },
  );

  test(
    "refs/tags/v<version> fails when only a branch of that name exists",
    () => {
      const repo = fixtureRepo({
        "docs/the-sweep.md": "# Grants\n",
      });
      branchWith(repo, "v2.0.0", { "x.txt": "x\n" });
      const { code, out, site } = build({
        FL_REF: "refs/tags/v2.0.0",
        FL_REPO: repo,
      });
      expect(code).not.toBe(0);
      // the fetch failed, not something later (a missing Hugo would also exit non-zero)
      expect(out).toContain("couldn't find remote ref refs/tags/v2.0.0");
      expect(existsSync(join(site, "public"))).toBe(false);
    },
    { timeout: 60_000 },
  );

  test("a FL_REF that isn't a ref name is refused before any fetch", () => {
    for (const ref of ["--upload-pack=touch x", "main:main", "+main", "v1^"]) {
      const { code, out } = build({ FL_REF: ref, FL_REPO: "/nonexistent" });
      expect(code).not.toBe(0);
      expect(out).toContain("is not a branch or tag name");
    }
  });
});

describe("preview builds", () => {
  test(
    "PREVIEW_BASE_URL becomes the base URL everywhere and every response is noindex",
    () => {
      const repo = fixtureRepo({
        "docs/get-started/README.md": "# Get started\n\nInstall, then check.\n",
        "docs/the-sweep.md": "# Grants\n\nA grant lends a role.\n",
      });
      const base = "https://docs-convex-fleet-site.example.workers.dev/";
      const { code, out, site } = build({
        FL_REF: "main",
        FL_REPO: repo,
        PREVIEW_BASE_URL: base,
      });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const pub = (path: string) =>
        readFileSync(join(site, "public", path), "utf8");
      const grants = pub("the-sweep/index.html");
      expect(grants).toContain(
        `<link rel="canonical" href="${base}the-sweep/"`,
      );
      expect(grants).toContain(
        `<meta property="og:image" content="${base}brand/convex-fleet-og-light.png">`,
      );
      expect(grants).not.toContain("https://convex-fleet.dev/");
      expect(pub("llms.txt")).toContain(`${base}the-sweep/index.md`);
      expect(pub("_headers")).toEndWith("/*\n  X-Robots-Tag: noindex\n");
      expect(pub("_headers")).toContain("/*.md\n");
    },
    { timeout: 60_000 },
  );

  test("a PREVIEW_BASE_URL without https:// or the trailing slash is refused", () => {
    for (const url of ["http://x.example/", "https://x.example"]) {
      const { code, out } = build({
        FL_REF: "main",
        FL_REPO: "/nonexistent",
        PREVIEW_BASE_URL: url,
      });
      expect(code).not.toBe(0);
      expect(out).toContain("PREVIEW_BASE_URL");
    }
  });
});

describe("resolve-version", () => {
  /** Runs resolve-version.sh against a registry document on disk and a local repo. */
  function resolve(registry: string | undefined, repo: string) {
    const dir = tempDir();
    const url = `file://${join(dir, "latest.json")}`;
    if (registry !== undefined)
      writeFileSync(join(dir, "latest.json"), registry);
    const run = Bun.spawnSync([join(root, "scripts/resolve-version.sh")], {
      env: { ...process.env, NPM_LATEST_URL: url, FL_REPO: repo },
    });
    return {
      code: run.exitCode,
      stdout: run.stdout.toString(),
      stderr: run.stderr.toString(),
    };
  }

  /**
   * Runs resolve-version.sh against an in-process registry that answers `status` with `body`.
   * Async: Bun.spawnSync would block the event loop the server answers on.
   */
  async function resolveHttp(status: number, body: string, repo: string) {
    const server = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch: () =>
        new Response(body, {
          status,
          headers: { "Content-Type": "application/json" },
        }),
    });
    try {
      const proc = Bun.spawn([join(root, "scripts/resolve-version.sh")], {
        env: {
          ...process.env,
          NPM_LATEST_URL: `http://127.0.0.1:${server.port}/@sayedhfatimi%2fconvex-fleet/latest`,
          FL_REPO: repo,
        },
        stdout: "pipe",
        stderr: "pipe",
      });
      const [code, stdout, stderr] = await Promise.all([
        proc.exited,
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
      ]);
      return { code, stdout, stderr };
    } finally {
      server.stop(true);
    }
  }

  const tagged = () => {
    const repo = fixtureRepo({}, "1.2.3");
    git(repo, "tag", "-a", "v1.2.3", "-m", "v1.2.3");
    return repo;
  };

  test("prints v<version> when the tag exists", () => {
    const { code, stdout } = resolve(
      `{"name":"@sayedhfatimi/convex-fleet","version":"1.2.3"}`,
      tagged(),
    );
    expect(code).toBe(0);
    expect(stdout).toBe("v1.2.3\n");
  });

  test("fails with 'no tag' when only a branch has the name, or a longer tag ends with it", () => {
    const repo = fixtureRepo({});
    branchWith(repo, "v1.2.3", { "x.txt": "x\n" });
    git(repo, "tag", "-a", "old/v1.2.3", "-m", "x");
    const { code, stdout, stderr } = resolve(`{"version":"1.2.3"}`, repo);
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain("no tag v1.2.3");
  });

  test("fails with 'no tag' when the repo can't be read", () => {
    const { code, stderr } = resolve(
      `{"version":"1.2.3"}`,
      "/nonexistent/repo",
    );
    expect(code).toBe(1);
    expect(stderr).toContain("no tag v1.2.3");
  });

  test("fails with 'registry' when the registry can't be read or answers nonsense", () => {
    const repo = tagged();
    for (const doc of [
      undefined,
      "<html>oops</html>",
      `{"error":"x"}`,
      `{"version":"1.2.3; rm -rf /"}`,
    ]) {
      const { code, stdout, stderr } = resolve(doc, repo);
      expect(code).toBe(1);
      expect(stdout).toBe("");
      expect(stderr).toContain("registry");
    }
  });

  test("prints v<version> when the registry answers 200 over HTTP", async () => {
    const { code, stdout } = await resolveHttp(
      200,
      `{"name":"@sayedhfatimi/convex-fleet","version":"1.2.3"}`,
      tagged(),
    );
    expect(code).toBe(0);
    expect(stdout).toBe("v1.2.3\n");
  });

  test("exits 3 'not on npm yet' when the registry answers 404 and there is no release tag", async () => {
    const { code, stdout, stderr } = await resolveHttp(
      404,
      `"Not Found"`,
      fixtureRepo({}),
    );
    expect(code).toBe(3);
    expect(stdout).toBe("");
    expect(stderr).toContain("not on npm yet");
  });

  test("a 404 after a release (a v* tag exists) fails with 'registry', never a green skip", async () => {
    const { code, stdout, stderr } = await resolveHttp(
      404,
      `"Not Found"`,
      tagged(),
    );
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain("registry");
  });

  test("exits 3 when latest is the 0.0.0-stage holding version", () => {
    const repo = fixtureRepo({}, "0.0.0-stage");
    git(repo, "tag", "-a", "v0.0.0-stage", "-m", "x"); // even with a tag of that name
    const { code, stdout, stderr } = resolve(
      `{"name":"@sayedhfatimi/convex-fleet","version":"0.0.0-stage"}`,
      repo,
    );
    expect(code).toBe(3);
    expect(stdout).toBe("");
    expect(stderr).toContain("not on npm yet");
  });

  // convex-fleet's `latest` was the hand-published placeholder 0.0.0 before its first release
  // (S2 of the docs-site plan): "not on npm yet" only while the repo has no v* tag.
  test("exits 3 when latest is the 0.0.0 placeholder and there is no release tag", () => {
    const { code, stdout, stderr } = resolve(
      `{"name":"@sayedhfatimi/convex-fleet","version":"0.0.0"}`,
      fixtureRepo({}),
    );
    expect(code).toBe(3);
    expect(stdout).toBe("");
    expect(stderr).toContain(
      "not on npm yet: npm latest is the hand-published placeholder 0.0.0",
    );
  });

  test("0.0.0 after a release (a v* tag exists) fails, never a green skip", () => {
    const repo = fixtureRepo({}, "0.1.0");
    git(repo, "tag", "-a", "v0.1.0", "-m", "v0.1.0");
    const { code, stdout, stderr } = resolve(
      `{"name":"@sayedhfatimi/convex-fleet","version":"0.0.0"}`,
      repo,
    );
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain("npm latest is 0.0.0 but");
    expect(stderr).toContain("has release tags");
    expect(stderr).not.toContain("not on npm yet");
  });

  test("0.0.0 fails when the repo's tags can't be listed", () => {
    const { code, stdout, stderr } = resolve(
      `{"version":"0.0.0"}`,
      "/nonexistent/repo",
    );
    expect(code).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toContain("npm latest is 0.0.0");
    expect(stderr).toContain("can't be listed"); // the 0.0.0 branch, not the v0.0.0 tag lookup
    expect(stderr).not.toContain("not on npm yet");
  });

  test(
    "exits 1 'registry' on a 500",
    async () => {
      const { code, stdout, stderr } = await resolveHttp(
        500,
        `{"version":"1.2.3"}`,
        tagged(),
      );
      expect(code).toBe(1);
      expect(stdout).toBe("");
      expect(stderr).toContain("registry");
      expect(stderr).not.toContain("not on npm yet");
    },
    { timeout: 30_000 }, // curl retries a 5xx (--retry 3) before giving up
  );
});
