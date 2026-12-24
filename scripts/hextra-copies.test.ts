// The layouts copied from Hextra (themes/hextra, pinned at v0.13.0) differ from the theme's files
// only where they say so. For each copy, a line diff against the theme's file must be made of
// hunks that each carry a `convex-secrets` marker, and the theme lines those hunks replace must be
// exactly the ones pinned below. A Hextra bump that changes one of these files upstream fails
// here: port the upstream change into the copy (keeping the marked changes), then update the
// pinned lines.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const MARKER = "convex-secrets";

/** copy (under layouts/) → the theme file it comes from and the theme lines it replaces */
const COPIES: Record<string, { theme: string; replaces: string[] }> = {
  "_partials/sidebar.html": {
    theme: "_partials/sidebar.html",
    replaces: [
      `<ul class="hx:flex hx:flex-col hx:gap-1 hx:md:hidden">`,
      `{{ template "sidebar-main" (dict "context" site.Home "pageURL" $pageURL "page" $context "toc" true) -}}`,
      `<ul class="hx:flex hx:flex-col hx:gap-1 hx:max-md:hidden">`,
      `{{ template "sidebar-main" (dict "context" $navRoot "page" $context  "pageURL" $pageURL) }}`,
      `{{- template "sidebar-item-link" dict "context" $item "active" $active "open" $shouldOpen "title" (index $entry "title") "link" $item.RelPermalink -}}`,
      `{{- template "sidebar-item-link" dict "context" . "active" $active "open" $shouldOpen "title" $linkTitle "link" .RelPermalink -}}`,
    ],
  },
  "_partials/head.html": {
    theme: "_partials/head.html",
    replaces: ["{{ .Site.Title -}}"],
  },
  "_partials/toc.html": { theme: "_partials/toc.html", replaces: [] },
  "single.html": {
    theme: "docs/single.html",
    replaces: [
      `<main id="content" class="hx:w-full hx:min-w-0 hextra-max-content-width hx:px-6 hx:pt-4 hx:md:px-12">`,
      "{{ if .Title }}",
      `<div class="hx:flex hx:flex-col hx:sm:flex-row hx:items-start hx:sm:items-center hx:sm:justify-between hx:gap-4 hx:mb-4">`,
      `<h1 class="hx:mb-0">{{ .Title }}</h1>`,
      `{{ partial "components/page-context-menu" . }}`,
      "</div>",
      "{{ .Content }}",
    ],
  },
  "list.html": {
    theme: "docs/list.html",
    replaces: [
      `<main id="content" class="hx:w-full hx:min-w-0 hextra-max-content-width hx:px-6 hx:pt-4 hx:md:px-12">`,
      "{{ if .Title }}",
      `<div class="hx:flex hx:flex-col hx:sm:flex-row hx:items-start hx:sm:items-center hx:sm:justify-between hx:gap-4 hx:mb-4">`,
      `<h1 class="hx:mb-0">{{ .Title }}</h1>`,
      `{{ partial "components/page-context-menu" . }}`,
      "</div>",
      "{{ .Content }}",
    ],
  },
  "_markup/render-heading.html": {
    theme: "_markup/render-heading.html",
    replaces: [],
  },
};

type Hunk = { removed: string[]; added: string[] };

/** The hunks of a longest-common-subsequence line diff from `from` to `to`. */
function diff(from: string[], to: string[]): Hunk[] {
  const n = from.length;
  const m = to.length;
  // common[i][j]: the LCS length of from[i..] and to[j..]
  const common = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      common[i][j] =
        from[i] === to[j]
          ? common[i + 1][j + 1] + 1
          : Math.max(common[i + 1][j], common[i][j + 1]);
  const hunks: Hunk[] = [];
  let hunk: Hunk | undefined;
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && from[i] === to[j]) {
      hunk = undefined;
      i++;
      j++;
      continue;
    }
    if (!hunk) {
      hunk = { removed: [], added: [] };
      hunks.push(hunk);
    }
    if (j < m && (i === n || common[i][j + 1] >= common[i + 1][j]))
      hunk.added.push(to[j++] ?? "");
    else hunk.removed.push(from[i++] ?? "");
  }
  return hunks;
}

const lines = (path: string) => readFileSync(path, "utf8").split("\n");

describe("Hextra copies", () => {
  for (const [copy, { theme, replaces }] of Object.entries(COPIES)) {
    test(`layouts/${copy} is themes/hextra/layouts/${theme} plus marked changes`, () => {
      const hunks = diff(
        lines(join(root, "themes/hextra/layouts", theme)),
        lines(join(root, "layouts", copy)),
      );
      const unmarked = hunks
        .filter((hunk) => !hunk.added.some((line) => line.includes(MARKER)))
        .map((hunk) => [
          ...hunk.removed.map((line) => `- ${line}`),
          ...hunk.added.map((line) => `+ ${line}`),
        ]);
      expect(unmarked).toEqual([]);
      expect(
        hunks.flatMap((hunk) => hunk.removed.map((l) => l.trim())),
      ).toEqual(replaces);
    });
  }
});
