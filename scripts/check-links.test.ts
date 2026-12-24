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
  const dir = mkdtempSync(join(tmpdir(), "cs-site-test-"));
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
 * The convex-secrets commit the reference layout tests build from GitHub: the one tag `v0.1.0`
 * points at. A SHA, so the pinned counts can't move under the tests. Re-pin to the next release's
 * tag commit when the docs change.
 */
const CONTENT_REF = "44c3d0e1fe3174be6b77206f5683769d72d0976b";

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
        "docs/rotation.md": [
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
        // the nested page is a reference one, so links climb out of reference/
        "docs/reference/mounting.md": [
          "# Mounting",
          "",
          "The code is [`x.ts`](../../example/convex/x.ts). Install as in [the README](../../README.md#install); see [the changelog](../../CHANGELOG.md), [time limits](../rotation.md#time-limits), [the section](README.md) and [`require`](../reference/secrets.md#require).",
          "",
        ].join("\n"),
        "docs/reference/README.md": "# API reference\n\nThe exports.\n",
        "docs/reference/secrets.md": [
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
        CS_REF: "main",
        CS_REPO: repo,
        HUGO_CF_BEACON_TOKEN: "",
      });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const pub = (path: string) =>
        readFileSync(join(site, "public", path), "utf8");

      // the footer: the release these docs are for, and the commits they were built from
      const footer = `<a href="https://github.com/sayedhfatimi/convex-secrets/tree/main" target="_blank" rel="noreferrer">Docs for v9.9.9</a>`;
      const home = pub("index.html");
      expect(home).toContain(
        `<meta property="og:image" content="https://convex-secrets.dev/brand/convex-secrets-og-light.png">`,
      );
      expect(home).not.toContain("cloudflareinsights");
      expect(home).toContain(footer);
      expect(home).toContain("site <code>unknown</code>"); // a temp copy isn't a checkout
      expect(home).toContain("A Valeon project");

      const check = pub("reference/mounting/index.html");
      expect(check).toContain(
        `href="https://github.com/sayedhfatimi/convex-secrets/blob/main/example/convex/x.ts"`,
      );
      expect(check).toContain(
        `href="https://github.com/sayedhfatimi/convex-secrets/blob/main/README.md#install"`,
      );
      expect(check).toContain(
        `href="https://github.com/sayedhfatimi/convex-secrets/blob/main/CHANGELOG.md"`,
      );
      expect(check).toContain(`href="/rotation/#time-limits"`);
      // README.md is its section; the reference sidebar links /reference/ too, so match the prose link
      expect(check).toContain(`<a href="/reference/">the section</a>`);
      expect(check).toContain(`href="/reference/secrets/#require"`);
      expect(check).toContain("<title>Mounting – convex-secrets</title>");
      expect(check).toContain(
        `<meta property="og:image" content="https://convex-secrets.dev/brand/convex-secrets-og-light.png">`,
      );
      expect(check).toContain(footer);
      expect(check).toContain(
        "https://github.com/sayedhfatimi/convex-secrets/edit/main/docs/reference/mounting.md",
      );

      expect(pub("get-started/index.html")).toContain(
        "https://github.com/sayedhfatimi/convex-secrets/edit/main/docs/get-started/README.md",
      );
      expect(pub("rotation/index.html")).toContain(
        "https://github.com/sayedhfatimi/convex-secrets/edit/main/docs/rotation.md",
      );
      const checks = pub("reference/secrets/index.html");
      expect(checks).toContain(
        "https://github.com/sayedhfatimi/convex-secrets/edit/main/docs/reference/secrets.md",
      );
      expect(checks).toContain(
        `<code class="cs-name">ctx</code><span class="cs-type">QueryCtx</span><span class="cs-qual cs-required">required</span>`,
      );
      expect(checkReference(join(site, "public"))).toEqual([]);

      expect(pub("changelog/index.html")).toContain(
        "<title>Changelog – convex-secrets</title>",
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
        "docs/rotation.md": "# Grants\n",
        "docs/not-in-nav.md": "# Not in nav\n",
      });
      const { code, out } = build({ CS_REF: "main", CS_REPO: repo });
      expect(code).not.toBe(0);
      expect(out).toContain("docs/not-in-nav.md");
    },
    { timeout: 60_000 },
  );

  test(
    "HTML comment lines in the docs stay out of the site, except inside code blocks",
    () => {
      const repo = fixtureRepo({
        "docs/rotation.md": [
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
      const { code, out, site } = build({ CS_REF: "main", CS_REPO: repo });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const grants = readFileSync(
        join(site, "public/rotation/index.html"),
        "utf8",
      );
      expect(grants).not.toContain("sample: condensed");
      expect(grants).toContain("kept: inside a code block");
    },
    { timeout: 60_000 },
  );
});

/**
 * The reference of convex-secrets at CONTENT_REF, page by page: entry headings (h2 and h3), labels,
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
  "secrets-client": {
    entries: 7,
    labels: 10,
    params: 7,
    defs: 2,
    defaults: 1,
    search: 8,
  },
  mounting: {
    entries: 2,
    labels: 3,
    params: 0,
    defs: 0,
    defaults: 0,
    search: 3,
  },
  secrets: {
    entries: 7,
    labels: 32,
    params: 28,
    defs: 11,
    defaults: 1,
    search: 8,
  },
  release: {
    entries: 2,
    labels: 11,
    params: 9,
    defs: 4,
    defaults: 0,
    search: 3,
  },
  rotation: {
    entries: 4,
    labels: 20,
    params: 15,
    defs: 5,
    defaults: 0,
    search: 5,
  },
  "check-and-events": {
    entries: 3,
    labels: 16,
    params: 12,
    defs: 3,
    defaults: 3,
    search: 4,
  },
  hooks: {
    entries: 6,
    labels: 9,
    params: 8,
    defs: 2,
    defaults: 0,
    search: 7,
  },
  envelope: {
    entries: 4,
    labels: 11,
    params: 8,
    defs: 5,
    defaults: 0,
    search: 5,
  },
  types: {
    entries: 24,
    labels: 2,
    params: 4,
    defs: 0,
    defaults: 0,
    search: 32,
  },
  testing: {
    entries: 9,
    labels: 10,
    params: 7,
    defs: 0,
    defaults: 3,
    search: 10,
  },
};

describe("reference layout", () => {
  let built: ReturnType<typeof build>;
  beforeAll(() => {
    built = build({ CS_REF: CONTENT_REF, HUGO_CF_BEACON_TOKEN: "" });
  }, 180_000);
  const pub = (path: string) =>
    readFileSync(join(built.site, "public", path), "utf8");

  test("reference pages render as parameter lists (pinned convex-secrets commit)", () => {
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
        entries: n(/<h[23] [^>]*class="cs-entry"/g),
        labels: n(/<p class="cs-label"/g),
        params: n(/<li class="cs-row">/g),
        defs: n(/<li class="cs-row cs-def">/g),
        defaults: n(/<span class="cs-default">/g),
        search: Object.keys(search[`/reference/${name}/`]?.data ?? {}).length,
      };
    }
    expect(counted).toEqual(PINNED);
    const labels: Record<string, number> = {};
    for (const name of Object.keys(PINNED))
      for (const [, label = ""] of pub(`reference/${name}/index.html`).matchAll(
        /<p class="cs-label" data-label="([^"]*)"/g,
      ))
        labels[label] = (labels[label] ?? 0) + 1;
    expect(labels).toEqual({
      Parameters: 25,
      Returns: 24,
      Errors: 21,
      Behaviour: 18,
      Example: 15,
      "See also": 18,
      Fields: 3,
    });

    const secrets = pub("reference/secrets/index.html");
    expect(secrets).toMatch(/<main id="content" class="[^"]*\bcs-ref\b/);
    // Hextra's attribute order: the search index splits pages on `<hN data-hextra-search-id="…"`
    expect(secrets).toContain(
      `<h2 data-hextra-search-id="creategroup" class="cs-entry">`,
    );
    // a linked type keeps its link; the <code> wrapper is dropped
    expect(secrets).toContain(
      `<code class="cs-name">args</code><span class="cs-type"><a href="/reference/types/#secretref">SecretRef</a></span><span class="cs-qual cs-required">required</span>`,
    );
    // a nested row under an object with a default
    expect(pub("reference/check-and-events/index.html")).toContain(
      `<code class="cs-name">args</code><span class="cs-type">{ keyring?: KeyringName }</span><span class="cs-default">default <code>{}</code></span></span><ul>\n<li class="cs-row"><span class="cs-row-head"><code class="cs-name">keyring</code>`,
    );
    expect(secrets).toContain(
      `<p class="cs-label" data-label="Returns">Returns</p><p><code>Promise&lt;GetResult&gt;</code>`,
    );
    expect(secrets).toContain(
      `<li class="cs-row cs-def"><span class="cs-row-head"><code>wrong_context</code>`,
    );
    // a label with text of its own keeps it, in a paragraph after the label
    expect(pub("reference/secrets-client/index.html")).toContain(
      `<p class="cs-label" data-label="Returns">Returns</p><p>a <code>Secrets</code>.</p>`,
    );
    // ...and when a list follows that text (check-and-events.md:19), the list stays after it
    expect(pub("reference/check-and-events/index.html")).toContain(
      `<p class="cs-label" data-label="Returns">Returns</p><p><code>Promise&lt;CheckReport&gt;</code>: one report per keyring, with <code>ok</code>, the <code>steps</code> in order (each <code>{ step, ok, detail? }</code>), and per kind:</p>\n<ul>\n<li>env: <code>versions</code>`,
    );

    // ", default X" becomes cs-default
    expect(secrets).toContain(
      `<code class="cs-name">hint</code><span class="cs-type"><a href="/reference/types/#hintspec">HintSpec</a></span><span class="cs-default">default <code>&quot;none&quot;</code></span></span>A plain-text hint`,
    );
    expect(pub("reference/testing/index.html")).toContain(
      `<code class="cs-name">name</code><span class="cs-type">string</span><span class="cs-default">default <code>&quot;secrets&quot;</code></span></span>`,
    );

    for (const path of ["keyrings/index.html", "get-started/index.html"]) {
      const html = pub(path);
      for (const name of ["cs-ref", "cs-entry", "cs-label", "cs-row"])
        expect(html).not.toContain(name);
    }

    // the landing page keeps its lists as written: no rows
    expect(pub("reference/index.html")).not.toContain("cs-row");

    // each entry's search fragment stops at its own end, never running on into the next
    // entry's name (what happens when the heading marker is missed)
    expect(
      search["/reference/release/"]?.data["releasekey#releaseKey"],
    ).toEndWith("See also: Releasing keys, Security.");
    const runOn: string[] = [];
    for (const [url, { data }] of Object.entries(search)) {
      if (!url.startsWith("/reference/")) continue;
      const titles = Object.keys(data).map((key) => key.split("#")[1]);
      for (const [key, text] of Object.entries(data))
        if (titles.some((title) => title && text.endsWith(`\n${title}`)))
          runOn.push(`${url} ${key}`);
    }
    expect(runOn).toEqual([]);

    const md = pub("reference/secrets/index.md");
    expect(md).toContain("**Parameters:**");
    expect(md).not.toContain(`class="cs-`); // the site's classes stay out of the markdown copy; prose may say "cs-"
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

  test("the reference has its own sidebar; the docs sidebar links to it once (pinned convex-secrets commit)", () => {
    const secrets = pub("reference/secrets/index.html");
    const desktop = sidebarList(secrets, "hx:max-md:hidden");
    expect(desktop).toMatch(/^<ul class="[^"]*\bcs-ref-side\b/);
    expect(desktop).toMatch(
      /href="\/get-started\/"[^>]*>\s*<span[^>]*>‹ Docs</,
    );
    expect(desktop).toContain("API reference");
    expect(secrets).toContain("cs-ref-back");
    expect(desktop).toMatch(
      /href="\/reference\/"[^>]*>\s*<span[^>]*>Overview</,
    );
    // Overview, then the 10 pages in nav.json order, and nothing else
    const pages = [
      "secrets-client",
      "mounting",
      "secrets",
      "release",
      "rotation",
      "check-and-events",
      "hooks",
      "envelope",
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
      /href="#creategroup"[^>]*>\s*<code>createGroup<\/code>/,
    );
    expect(desktop).toMatch(
      /href="#deletegroup"[^>]*>\s*<code>deleteGroup<\/code>/,
    );
    expect(desktop).toMatch(/<ul class="cs-ref-entries">/);
    expect(anchor(desktop, "#creategroup")).toContain("cs-ref-entry");
    // this page's entries are all level 2: no sub-entries
    expect(desktop).not.toContain("cs-ref-entry-sub");
    expect(anchor(desktop, "/reference/secrets/")).toContain(
      "hextra-sidebar-active-item",
    );
    expect(anchor(desktop, "/reference/secrets-client/")).not.toContain(
      "hextra-sidebar-active-item",
    );

    // the page with the most entries lists every one of them; its entries are level 3, under
    // headings that are not entries
    const types = sidebarList(
      pub("reference/types/index.html"),
      "hx:max-md:hidden",
    );
    expect(types.match(/class="[^"]*\bcs-ref-entry\b/g)).toHaveLength(24);
    expect(types.match(/class="[^"]*\bcs-ref-entry-sub\b/g)).toHaveLength(24);
    expect(types).toMatch(/href="#secretref"[^>]*>\s*<code>SecretRef<\/code>/);
    // one entry per export and option of the Secrets client
    const client = sidebarList(
      pub("reference/secrets-client/index.html"),
      "hx:max-md:hidden",
    );
    expect(client.match(/class="[^"]*\bcs-ref-entry\b/g)).toHaveLength(7);
    expect(client).toMatch(
      /href="#optionskeyrings"[^>]*>\s*<code>options\.keyrings<\/code>/,
    );

    const mobile = sidebarList(secrets, "hx:md:hidden");
    expect(mobile).toMatch(/^<ul class="[^"]*\bcs-ref-side\b/);
    for (const link of [
      "/get-started/",
      "/reference/",
      "/guides/",
      "/changelog/",
    ])
      expect(mobile).toContain(`href="${link}"`);
    expect(mobile).toMatch(
      /href="#creategroup"[^>]*>\s*<code>createGroup<\/code>/,
    );

    const docs = sidebarList(pub("keyrings/index.html"), "hx:max-md:hidden");
    expect(docs).not.toContain("cs-ref-side");
    expect(docs.split(`href="/reference/"`)).toHaveLength(2);
    expect(docs).not.toContain(`href="/reference/secrets/"`);
    const ref = docs.indexOf(`href="/reference/"`);
    const item = docs.slice(
      docs.lastIndexOf("<li", ref),
      docs.indexOf("</li>", ref),
    );
    expect(item).toContain("API reference");
    expect(item).not.toContain("hextra-sidebar-collapsible-button");
    expect(docs).toContain(`href="/keyrings/"`);
    expect(docs).toContain(`href="/groups-and-secrets/"`);
    expect(docs).toContain(`href="/verified-live/"`);
  });

  test("the real homepage and llms.txt: every link resolves, the guides are linked, with the live demo and npm links (pinned convex-secrets commit)", () => {
    const links = checkLinks(join(built.site, "public"));
    expect(links.out).toStartWith("ok:");
    expect(links.code).toBe(0);

    const home = pub("index.html");
    // the navbar links /guides/ by itself; these two are the homepage's own cards
    expect(home).toContain(`href="/guides/users-api-keys/"`);
    expect(home).toContain(`href="/guides/env-to-kms/"`);
    // the demo is live (demo.convex-secrets.dev): the hero's second button links it, in a new tab,
    // where "API reference" was (the reference stays in the navbar and "Read the docs")
    expect(home).toMatch(
      /<a href="https:\/\/demo\.convex-secrets\.dev" class="not-prose [^"]*" target="_blank" rel="noreferrer">Live demo\s*<\/a>/,
    );
    expect(home.match(/demo\.convex-secrets\.dev/g)).toHaveLength(1);
    expect(home).not.toMatch(/class="not-prose [^"]*"[^>]*>API reference/);
    // 0.1.0 is on npm: the install command links the package page, with the npm mark
    expect(home).toMatch(
      /<a class="cs-npm" href="https:\/\/www\.npmjs\.com\/package\/@sayedhfatimi\/convex-secrets"><svg aria-hidden="true"[^>]*>.*?<\/svg><span>@sayedhfatimi\/convex-secrets on npm<\/span><\/a>/,
    );
    expect(home.match(/npmjs\.com/g)).toHaveLength(1);
    // the badge claims live testing for AWS KMS only, and links the evidence
    expect(home).toMatch(
      /<a href="\/verified-live\/"[^>]*>\s*AWS KMS tested live\u00a0→/,
    );
    // ...and it is the page's only live claim, in any form. The count runs over the whole built
    // HTML, head meta included, so a description or meta tag making a live claim counts too (the
    // href `/verified-live/` matches neither pattern)
    expect(home.match(/tested live|live[- ]tested/gi)).toHaveLength(1);
    expect(home).not.toMatch(/verified live|\bproven\b/i);
    // the agent block (everything before the first section) names this package, its fake KMS
    // for tests, and an example markdown copy that is built
    const llms = pub("llms.txt");
    const agents = llms.slice(0, llms.indexOf("\n## "));
    expect(agents).toContain("`@sayedhfatimi/convex-secrets`");
    expect(agents).toContain("registerProvider");
    expect(agents).toContain("fakeKmsProvider");
    expect(agents).toContain("`@sayedhfatimi/convex-secrets/test`");
    const example = agents.match(
      /for example https:\/\/convex-secrets\.dev\/(\S+?index\.md)/,
    )?.[1];
    expect(example).toBeDefined();
    expect(existsSync(join(built.site, "public", example ?? "missing"))).toBe(
      true,
    );
    // every top-level page sorts before the first section after Get started: one Docs group
    expect(llms.match(/^## Docs$/gm)).toHaveLength(1);
    expect(llms.match(/^## Guides$/gm)).toHaveLength(1);
    // nothing of the sibling sites' agent blocks, in this one (the docs themselves may name the
    // siblings, as With the sibling components does; the desktop app's name is spelled in pieces:
    // names.test.ts forbids it)
    for (const name of [
      "defineAccess",
      "Email",
      "sign-in adapter",
      "Objects",
      "uploadTo",
      "useUpload",
      "/react",
      "Fleet",
      "envCredentials",
      "bootedHandler",
      ["Fleet", "Deck"].join(""),
    ])
      expect(agents).not.toContain(name);
  });

  test(
    'a decimal default stays whole; a later or linked "Defaults to" stays in the prose; an unclosed paren never makes a row',
    () => {
      const repo = fixtureRepo({
        "docs/reference/README.md": "# API reference\n\nThe exports.\n",
        "docs/reference/secrets.md": [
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
      const { code, out, site } = build({ CS_REF: "main", CS_REPO: repo });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const checks = readFileSync(
        join(site, "public/reference/secrets/index.html"),
        "utf8",
      );
      expect(checks).toContain(
        `<code class="cs-name">factor</code><span class="cs-type">number</span><span class="cs-default">default 1.5</span></span>How much to back off.`,
      );
      expect(checks).toContain(
        `<code class="cs-name">ratio</code><span class="cs-type">number</span><span class="cs-default">default 0.25</span><span class="cs-qual">optional</span></span>The share kept.`,
      );
      // "Defaults to" pulls up only as a row's opening sentence, and never across a tag
      for (const name of ["ttl", "link"]) {
        const row = checks.match(
          new RegExp(`<code class="cs-name">${name}</code>[\\s\\S]*?</li>`),
        )?.[0];
        expect(row).toContain(`<span class="cs-qual">optional</span>`);
        expect(row).not.toContain("cs-default");
        expect(row).toContain("Defaults to the");
      }
      expect(checks).toContain("<li><code>mode</code> (see below</li>");
      expect(checks).not.toContain(`<code class="cs-name">mode</code>`);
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
      const { code, out, site } = build({ CS_REF: "main", CS_REPO: repo });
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
          `<h[23] data-hextra-search-id="([^"]+)" class="cs-entry"><code>${html}</code>`,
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
      const sub = /<h3 data-hextra-search-id="([^"]+)" class="cs-entry">/.exec(
        policy,
      )?.[1];
      expect(anchor(desktop, `#${sub}`)).toContain("cs-ref-entry-sub");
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
        "docs/rotation.md": [
          "# Grants",
          "",
          "This page covers [grants](reference/grants.md#grant) and `openGrant`. It is **short**.",
          "",
          "A second paragraph, never in the description.",
          "",
        ].join("\n"),
        "docs/guides/README.md": [
          "# Key holders",
          "",
          "This page compares what the two key holders support.",
          "",
          "| | Env | AWS KMS |",
          "| --- | --- | --- |",
          "| Reads in a query | yes | no |",
          "",
        ].join("\n"),
        "docs/keyrings.md": [
          "# Env key set-up",
          "",
          "<!-- sample: condensed -->",
          "1. **Key.** A list item.",
          "",
          "```ts",
          "const notProse = 1;",
          "```",
          "",
          "After the list, the prose.",
          "",
        ].join("\n"),
        "docs/errors.md": `# Staff reach\n\n${long}\n`,
      });
      const { code, out, site } = build({ CS_REF: "main", CS_REPO: repo });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const description = (path: string) =>
        readFileSync(join(site, "public", path, "index.html"), "utf8").match(
          /<meta name="description" content="([^"]*)"/,
        )?.[1];

      expect(description("rotation")).toBe(
        "This page covers grants and openGrant. It is short.",
      );
      expect(description("rotation")).not.toStartWith("Grants This");
      expect(description("guides")).toBe(
        "This page compares what the two key holders support.",
      );
      expect(description("keyrings")).toBe("After the list, the prose.");
      const cut = description("errors") ?? "";
      expect(cut).toEndWith("…");
      expect(cut.length).toBeLessThanOrEqual(200);
      expect(description("changelog")).toBe(
        "Every convex-secrets release and what changed.",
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
        "docs/rotation.md": "# Grants\n",
      });
      const { code, out, site } = build({
        CS_REF: "main",
        CS_REPO: repo,
        HUGO_CF_BEACON_TOKEN: "t0ken",
      });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const grants = readFileSync(
        join(site, "public/rotation/index.html"),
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
        "docs/rotation.md":
          "# Grants\n\nA grant lends a role for a while. More text.\n\n## Time limits\n\nEvery grant ends.\n",
        "docs/get-started/README.md": "# Get started\n\nInstall, then check.\n",
        "docs/reference/README.md": "# API reference\n\nThe exports.\n",
        "docs/reference/mounting.md": [
          "# First check",
          "",
          "A check asks one question. Then it answers.",
          "",
          "Code is [`firstCheck.ts`](../../example/convex/firstCheck.ts); see [Time limits](../rotation.md#time-limits), [the section](README.md) and [the top](#top).",
          "",
          "```ts",
          "const kept = list[0](../not-a-link.md);",
          "```",
          "",
        ].join("\n"),
      });
      const { code, out, site } = build({ CS_REF: "main", CS_REPO: repo });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const pub = (path: string) =>
        readFileSync(join(site, "public", path), "utf8");

      // llms.txt: title, summary, then one entry per page
      const llms = pub("llms.txt");
      const lines = llms.split("\n");
      expect(lines[0]).toBe("# convex-secrets");
      expect(lines[2]).toStartWith("> Secrets for Convex, any key.");
      const entries = lines.filter((line) => line.startsWith("- ["));
      const pages = [
        "get-started",
        "rotation",
        "reference",
        "reference/mounting",
        "changelog",
      ];
      expect(entries).toHaveLength(pages.length);
      // the title is nav.json's, not the page's own heading
      expect(llms).toContain(
        "- [Mounting](https://convex-secrets.dev/reference/mounting/index.md): A check asks one question.",
      );
      expect(llms).toContain("\n## Get started\n");
      // every top-level page sorts before the first section after Get started: one Docs group
      expect(llms.match(/^## Docs$/gm)).toHaveLength(1);
      expect(llms).toContain("\n## API reference\n");
      // every entry's markdown copy is a built file; the homepage is not listed
      for (const entry of entries) {
        const url = entry.match(
          /\]\(https:\/\/convex-secrets\.dev\/([^)]*)\)/,
        )?.[1];
        expect(existsSync(join(site, "public", url ?? "missing"))).toBe(true);
      }
      expect(existsSync(join(site, "public/index.md"))).toBe(false);

      // llms-full.txt: every title, in nav order, no homepage shortcodes
      const full = pub("llms-full.txt");
      const at = [
        "Get started",
        "Rotation",
        "API reference",
        "Mounting",
        "Changelog",
      ].map((t) =>
        full.indexOf(`\ntitle: "${t}"\nurl: https://convex-secrets.dev/`),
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
        "](https://github.com/sayedhfatimi/convex-secrets/blob/main/example/convex/firstCheck.ts)",
      );
      expect(md).toContain(
        "](https://convex-secrets.dev/rotation/#time-limits)",
      );
      expect(md).toContain("](https://convex-secrets.dev/reference/)");
      expect(md).toContain(
        "](https://convex-secrets.dev/reference/mounting/#top)",
      );
      expect(md).toContain("list[0](../not-a-link.md)");
      expect(full).toContain(
        "](https://convex-secrets.dev/rotation/#time-limits)",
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
        "docs/rotation.md": "# Grants\n\nA grant lends a role.\n",
        "docs/get-started/README.md": "# Get started\n\nInstall, then check.\n",
        "docs/reference/mounting.md": "# Mounting\n\nThe component mounts.\n",
      });
      const { code, out, site } = build({ CS_REF: "main", CS_REPO: repo });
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
        const footer = html.slice(html.indexOf(`<div class="cs-footer">`));
        expect(footer).toContain(
          `For AI assistants: <a href="/llms.txt">llms.txt</a> · <a href="/llms-full.txt">llms-full.txt</a>`,
        );
      }

      // the sitemap: every page, plus the two text files
      const sitemap = pub("sitemap.xml");
      expect(sitemap).toContain(
        "<loc>https://convex-secrets.dev/reference/mounting/</loc>",
      );
      expect(sitemap).toContain(
        "<loc>https://convex-secrets.dev/llms.txt</loc>",
      );
      expect(sitemap).toContain(
        "<loc>https://convex-secrets.dev/llms-full.txt</loc>",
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
        { CS_REF: "main", CS_REPO: repo },
        {
          "home/_index.md": [
            "---",
            'title: "convex-secrets"',
            "layout: hextra-home",
            "---",
            "",
            '{{< use-case title="Support access" link="/rotation/" >}}',
            "Staff borrow a role for a while.",
            "{{< /use-case >}}",
            "",
          ].join("\n"),
        },
      );
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);

      const home = readFileSync(join(site, "public/index.html"), "utf8");
      expect(home).toContain(`<a href="/rotation/">Support access</a>`);

      const links = checkLinks(join(site, "public"));
      expect(links.code).not.toBe(0);
      expect(links.out).toContain("/index.html: /rotation/");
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

/** A one-commit git repo (branch `main`) shaped like convex-secrets, plus `files`. */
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
          "docs/rotation.md": "# Grants\n\nFrom the tag.\n",
        },
        "1.0.0",
      );
      git(repo, "tag", "-a", "v1.0.0", "-m", "v1.0.0");
      branchWith(repo, "v1.0.0", {
        "docs/rotation.md": "# Grants\n\nFrom the branch.\n",
        "package.json": `{ "version": "6.6.6" }\n`,
      });
      const { code, out, site } = build({
        CS_REF: "refs/tags/v1.0.0",
        CS_REPO: repo,
      });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const grants = readFileSync(
        join(site, "public/rotation/index.html"),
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
        `<a href="https://github.com/sayedhfatimi/convex-secrets/tree/v1.0.0" target="_blank" rel="noreferrer">Docs for v1.0.0</a>`,
      );
    },
    { timeout: 60_000 },
  );

  test(
    "refs/tags/v<version> fails when only a branch of that name exists",
    () => {
      const repo = fixtureRepo({
        "docs/rotation.md": "# Grants\n",
      });
      branchWith(repo, "v2.0.0", { "x.txt": "x\n" });
      const { code, out, site } = build({
        CS_REF: "refs/tags/v2.0.0",
        CS_REPO: repo,
      });
      expect(code).not.toBe(0);
      // the fetch failed, not something later (a missing Hugo would also exit non-zero)
      expect(out).toContain("couldn't find remote ref refs/tags/v2.0.0");
      expect(existsSync(join(site, "public"))).toBe(false);
    },
    { timeout: 60_000 },
  );

  test("a CS_REF that isn't a ref name is refused before any fetch", () => {
    for (const ref of ["--upload-pack=touch x", "main:main", "+main", "v1^"]) {
      const { code, out } = build({ CS_REF: ref, CS_REPO: "/nonexistent" });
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
        "docs/rotation.md": "# Grants\n\nA grant lends a role.\n",
      });
      const base = "https://docs-convex-secrets-site.example.workers.dev/";
      const { code, out, site } = build({
        CS_REF: "main",
        CS_REPO: repo,
        PREVIEW_BASE_URL: base,
      });
      expect(out).not.toContain("ERROR");
      expect(code).toBe(0);
      const pub = (path: string) =>
        readFileSync(join(site, "public", path), "utf8");
      const grants = pub("rotation/index.html");
      expect(grants).toContain(`<link rel="canonical" href="${base}rotation/"`);
      expect(grants).toContain(
        `<meta property="og:image" content="${base}brand/convex-secrets-og-light.png">`,
      );
      expect(grants).not.toContain("https://convex-secrets.dev/");
      expect(pub("llms.txt")).toContain(`${base}rotation/index.md`);
      expect(pub("_headers")).toEndWith("/*\n  X-Robots-Tag: noindex\n");
      expect(pub("_headers")).toContain("/*.md\n");
    },
    { timeout: 60_000 },
  );

  test("a PREVIEW_BASE_URL without https:// or the trailing slash is refused", () => {
    for (const url of ["http://x.example/", "https://x.example"]) {
      const { code, out } = build({
        CS_REF: "main",
        CS_REPO: "/nonexistent",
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
      env: { ...process.env, NPM_LATEST_URL: url, CS_REPO: repo },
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
          NPM_LATEST_URL: `http://127.0.0.1:${server.port}/@sayedhfatimi%2fconvex-secrets/latest`,
          CS_REPO: repo,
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
      `{"name":"@sayedhfatimi/convex-secrets","version":"1.2.3"}`,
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
      `{"name":"@sayedhfatimi/convex-secrets","version":"1.2.3"}`,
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
      `{"name":"@sayedhfatimi/convex-secrets","version":"0.0.0-stage"}`,
      repo,
    );
    expect(code).toBe(3);
    expect(stdout).toBe("");
    expect(stderr).toContain("not on npm yet");
  });

  // npm `latest` can be the hand-published placeholder 0.0.0 before a package's first release
  // (S2 of the docs-site plan): "not on npm yet" only while the repo has no v* tag.
  test("exits 3 when latest is the 0.0.0 placeholder and there is no release tag", () => {
    const { code, stdout, stderr } = resolve(
      `{"name":"@sayedhfatimi/convex-secrets","version":"0.0.0"}`,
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
      `{"name":"@sayedhfatimi/convex-secrets","version":"0.0.0"}`,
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
