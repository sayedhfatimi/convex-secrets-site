#!/usr/bin/env bash
# Prints the tag production builds from: v<version> of npm's `latest` for @sayedhfatimi/convex-secrets,
# after checking that convex-secrets has that tag. The build then fetches refs/tags/v<version>.
# Exits 3, with "not on npm yet" on stderr and nothing on stdout, when the package isn't published:
#   - the registry answers HTTP 404 for it and convex-secrets has no v* tag yet (after a release a
#     404 is an error: exit 1);
#   - `latest` is 0.0.0-stage, the holding version a new package carries between
#     `npm stage publish` and its approval;
#   - `latest` is 0.0.0, the placeholder hand-published to claim the name, and convex-secrets has no
#     v* tag yet (after a release a 0.0.0 answer is an error: exit 1).
#   ci.yml then builds its PRE_RELEASE_REF instead; deploy.yml deploys nothing.
# Exits 1, with a message on stderr and nothing on stdout, when:
#   - the registry can't be read, answers any other non-2xx status, or its answer has no usable
#     version ("registry" in the message);
#   - convex-secrets has no tag v<version>, or its tags can't be listed ("no tag" in the message).
# Production never falls back to another ref.
#   CS_REPO          where to look for the tag (default: GitHub; a local path works)
#   NPM_LATEST_URL   the registry document to read (default: npm's `latest` for the package; a
#                    file:// URL works, read as a 2xx answer)
set -euo pipefail
CS_REPO="${CS_REPO:-https://github.com/sayedhfatimi/convex-secrets.git}"
NPM_LATEST_URL="${NPM_LATEST_URL:-https://registry.npmjs.org/@sayedhfatimi%2fconvex-secrets/latest}"
export GIT_TERMINAL_PROMPT=0 # a missing GitHub repo asks for credentials; fail instead

# No -f: the status is read, so a 404 (not published) is told apart from a network failure or a
# 5xx. curl reports 000 for a file:// document.
body=$(mktemp)
trap 'rm -f "$body"' EXIT
if ! status=$(curl -sS --retry 3 --max-time 30 -o "$body" -w '%{http_code}' "$NPM_LATEST_URL"); then
  echo "error: could not read the npm registry ($NPM_LATEST_URL)" >&2
  exit 1
fi
case "$status" in
  2?? | 000) ;;
  404)
    # Only before the first release: once convex-secrets has a v* tag, a 404 (a typo in the URL, an
    # unpublish, a rename) is an error, never a quiet green skip. A package being released already
    # exists (0.0.0-stage), so the release window answers 200, not 404.
    if ! released=$(git ls-remote --tags "$CS_REPO" 'refs/tags/v*'); then
      echo "error: the npm registry answered 404 ($NPM_LATEST_URL) and the tags of $CS_REPO can't be listed" >&2
      exit 1
    fi
    if [ -n "$released" ]; then
      echo "error: the npm registry answered 404 ($NPM_LATEST_URL), but $CS_REPO has release tags" >&2
      exit 1
    fi
    echo "not on npm yet: the registry has no @sayedhfatimi/convex-secrets ($NPM_LATEST_URL answered 404)" >&2
    exit 3
    ;;
  *)
    echo "error: the npm registry answered HTTP ${status:0:3} ($NPM_LATEST_URL)" >&2
    exit 1
    ;;
esac
version=$(jq -r '.version // empty' "$body" 2>/dev/null || true)
# semver: major.minor.patch with an optional prerelease; anything else is not a tag we build
if ! [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]]; then
  echo "error: the npm registry's answer has no usable version ($NPM_LATEST_URL): '${version:0:80}'" >&2
  exit 1
fi
if [ "$version" = 0.0.0-stage ]; then
  echo "not on npm yet: npm latest is the holding version 0.0.0-stage, awaiting approval ($NPM_LATEST_URL)" >&2
  exit 3
fi
if [ "$version" = 0.0.0 ]; then
  # The placeholder that claimed the name. Only before the first release, as with a 404: once
  # convex-secrets has a v* tag, a 0.0.0 answer is an error, never a quiet green skip.
  if ! released=$(git ls-remote --tags "$CS_REPO" 'refs/tags/v*'); then
    echo "error: npm latest is 0.0.0 ($NPM_LATEST_URL) and the tags of $CS_REPO can't be listed" >&2
    exit 1
  fi
  if [ -n "$released" ]; then
    echo "error: npm latest is 0.0.0 but $CS_REPO has release tags ($NPM_LATEST_URL)" >&2
    exit 1
  fi
  echo "not on npm yet: npm latest is the hand-published placeholder 0.0.0 ($NPM_LATEST_URL)" >&2
  exit 3
fi

tag="v$version"
if ! refs=$(git ls-remote --tags "$CS_REPO" "refs/tags/$tag"); then
  echo "error: no tag $tag can be confirmed: listing the tags of $CS_REPO failed (npm latest is $version)" >&2
  exit 1
fi
if ! grep -qE "[[:space:]]refs/tags/${tag//./\\.}$" <<<"$refs"; then
  echo "error: no tag $tag in $CS_REPO (npm latest is $version); production builds only from that tag" >&2
  exit 1
fi
echo "$tag"
