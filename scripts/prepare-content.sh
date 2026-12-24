#!/usr/bin/env bash
# Fills the Hugo inputs from the convex-secrets clone in src/ (never edits src/):
#   content/            every docs/**/*.md except docs/README.md (GitHub's index) and docs/brand/;
#                       README.md becomes _index.md; front matter {title, weight, editURL,
#                       repoPath} from nav.json, keyed by the path under docs/, and description
#                       from the page's first paragraph (see description). A page missing
#                       from nav.json fails the build; a nav entry without a file is skipped.
#                       Lines that are only an HTML comment are dropped (see strip_comments).
#   content/_index.md   the homepage, from home/_index.md when the site has one
#   content/changelog/  CHANGELOG.md, titled by its first `# heading`
#   static/brand/       docs/brand/ (logos, icon, link previews)
#   assets/brand/       icon-512.png again, for Hugo to resize into the favicons
#   data/build.json     { ref, version (package.json at the ref), commit, siteCommit (this repo's
#                       HEAD, "unknown" outside a git checkout of it), builtAt (UTC date) }
#   CS_REF  the ref src/ was cloned at (required)
set -euo pipefail
cd "$(dirname "$0")/.."
: "${CS_REF:?set CS_REF to the convex-secrets ref in src/}"
EDIT_BASE="https://github.com/sayedhfatimi/convex-secrets/edit/main"

rm -rf content static/brand assets/brand data/build.json
mkdir -p content static/brand assets/brand data

# front_matter <title> <weight> <repo path> <description>: YAML with JSON-quoted strings (valid
# YAML). The description feeds <meta name="description"> and the link previews; without it Hextra
# uses Hugo's summary, which starts with the page's own `# heading` and picks up table cells.
front_matter() {
  jq -rn --arg title "$1" --argjson weight "$2" --arg path "$3" --arg base "$EDIT_BASE" \
    --arg description "$4" \
    '"---\ntitle: \($title | @json)\nweight: \($weight)\ndescription: \($description | @json)\neditURL: \("\($base)/\($path)" | @json)\nrepoPath: \($path | @json)\n---"'
}

# description <file> <fallback>: the first prose paragraph after the `# heading`, as plain text
# (links → their text, no backticks or bold), cut to whole sentences: at least ~120 characters
# when the sentences allow, at most 200 (one longer sentence is cut at a word, with "…").
# Tables, lists, code blocks, quotes, headings and HTML lines before it are skipped. With no such
# paragraph, <fallback> (the title).
description() {
  local para
  para=$(awk '
    /^[[:space:]]*(```|~~~)/ { if (started) exit; fence = !fence; next }
    fence { next }
    !heading { if (/^# /) heading = 1; next }
    /^[[:space:]]*$/ { if (started) exit; next }
    /^([[:space:]]|[|#<>]|([*+-]|[0-9]+[.)])[[:space:]]|(---|\*\*\*))/ { if (started) exit; next }
    { started = 1; printf "%s ", $0 }' "$1")
  jq -rn --arg p "$para" --arg fallback "$2" '
    ($p
      | gsub("!?\\[(?<t>[^\\]]*)\\]\\([^)]*\\)"; "\(.t)")
      | gsub("<[^>]+>"; "") | gsub("`"; "") | gsub("\\*\\*|__"; "")
      | gsub("\\s+"; " ") | ltrimstr(" ") | rtrimstr(" ")) as $text
    | if $text == "" then $fallback else
        (reduce ($text | splits("(?<=[.!?])\\s+")) as $s ({d: "", done: false};
          if .done then .
          elif .d == "" then .d = $s
          elif (.d | length) < 120 and ((.d | length) + 1 + ($s | length)) <= 200 then .d += " " + $s
          else .done = true end) | .d
        | if length > 200 then (.[0:197] | sub("\\s+\\S*$"; "")) + "…" else . end)
      end'
}

# strip_comments <file>: drops lines that are only an HTML comment (`<!-- sample: condensed -->`,
# `<!-- START/END: … -->`), outside code blocks. They guide the repo's checks; GitHub hides them.
strip_comments() {
  awk '/^[[:space:]]*(```|~~~)/ { fence = !fence }
       !fence && /^[[:space:]]*<!--.*-->[[:space:]]*$/ { next }
       { print }' "$1"
}

missing=()
while IFS= read -r -d '' file; do
  rel="${file#src/docs/}"
  case "$rel" in README.md | brand/*) continue ;; esac
  dest="content/$rel"
  if [[ "$rel" == *.md ]]; then
    entry=$(jq -c --arg p "$rel" '.[$p] // empty' nav.json)
    if [ -z "$entry" ]; then
      missing+=("docs/$rel")
      continue
    fi
    [ "$(basename "$rel")" = README.md ] && dest="$(dirname "$dest")/_index.md"
    mkdir -p "$(dirname "$dest")"
    title=$(jq -r .title <<<"$entry")
    { front_matter "$title" "$(jq -r .weight <<<"$entry")" "docs/$rel" "$(description "$file" "$title")"; strip_comments "$file"; } > "$dest"
  else
    mkdir -p "$(dirname "$dest")"
    cp "$file" "$dest"
  fi
done < <(find src/docs -type f -print0 | sort -z)

if [ ${#missing[@]} -gt 0 ]; then
  printf 'docs page(s) missing from nav.json (add a title and weight):\n' >&2
  printf '  %s\n' "${missing[@]}" >&2
  exit 1
fi

[ -f home/_index.md ] && cp home/_index.md content/_index.md

mkdir -p content/changelog
changelog_title=$(grep -m1 -E '^# ' src/CHANGELOG.md | sed -E 's/^#[[:space:]]+//; s/[[:space:]]+$//' || true)
{ front_matter "${changelog_title:-Changelog}" 1000 CHANGELOG.md "Every convex-secrets release and what changed."; strip_comments src/CHANGELOG.md; } > content/changelog/_index.md

[ -d src/docs/brand ] && find src/docs/brand -maxdepth 1 -type f ! -name '*.md' -exec cp {} static/brand/ \;
[ -f src/docs/brand/icon-512.png ] && cp src/docs/brand/icon-512.png assets/brand/

# This repo's commit, only when this folder is the top of its own checkout (not a copy inside
# another repo, as in the tests' temp dirs).
site_commit=unknown
if [ "$(git rev-parse --show-toplevel 2>/dev/null)" = "$(pwd -P)" ]; then
  site_commit=$(git rev-parse HEAD 2>/dev/null || echo unknown)
fi
jq -n --arg ref "$CS_REF" --arg version "$(jq -r .version src/package.json)" \
  --arg commit "$(git -C src rev-parse HEAD)" --arg siteCommit "$site_commit" \
  --arg builtAt "$(date -u +%F)" \
  '{ref: $ref, version: $version, commit: $commit, siteCommit: $siteCommit, builtAt: $builtAt}' > data/build.json
echo "prepared content from convex-secrets $CS_REF ($(git -C src rev-parse --short HEAD)): $(find content -name '*.md' | wc -l) pages"
