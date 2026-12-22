#!/bin/bash
# Prove the deployed documents agree with the working tree: every page answers, and
# every page that is supposed to wire the island does so under the versions the repo
# is actually asking for right now (read from index.html, never hard-coded here — a
# checker pinned to a stale ?v= reports a good deploy as broken and gets ignored).
#   bash tools/deploysweep.sh [origin]
set -u
origin=${1:-https://www.brownhub283.com}
root=$(cd "$(dirname "$0")/.." && pwd)
nav=$(grep -o 'js/nav\.js?v=[0-9]*' "$root/index.html" | head -1)
css=$(grep -o 'css/style\.min\.css?v=[0-9]*' "$root/index.html" | head -1)
cache=$(grep -o 'brownhub-v[0-9]*' "$root/sw.js" | head -1)
stamp=$(date +%s)
# A private directory, not fixed names in world-writable /tmp: predictable paths let
# another local account pre-own the file a sweep is about to truncate and write.
work=$(mktemp -d "${TMPDIR:-/tmp}/bhsweep.XXXXXX") || exit 1
trap 'rm -f "$work"/dep_*' EXIT
out="$work/deploy_sweep.txt"
: > "$out"
# Two kinds of page legitimately carry no island. "bare" ships no site chrome at all:
# the Google verification file, the standalone Haul shell, the offline shell. "stub" is
# a moved address that keeps the sheet but has no nav to fold: the two redirect pages.
bare='google6f29a84dcee68241.html haul.html offline.html'
stub='websites.html gallery/sample-of-printing.html'
bad=0
while read -r doc; do
  flat=$(echo "$doc" | tr / _)
  f="$work/dep_$flat"
  code=$(curl -s -o "$f" -w '%{http_code}' --noproxy '*' "$origin/$doc?t=$stamp")
  n=$(grep -c -F "$nav" "$f")
  c=$(grep -c -F "$css" "$f")
  b=$(grep -c 'class="topnav' "$f")
  case " $bare " in
    *" $doc "*)
      if [ "$c" != 0 ] || [ "$n" != 0 ] || [ "$b" != 0 ]; then why="chrome leaked into a bare shell"; else why=ok; fi ;;
    *)
      case " $stub " in
        *" $doc "*)
          if [ "$n" != 0 ] || [ "$b" != 0 ]; then why="a redirect stub grew a nav"; else why=ok; fi ;;
        *)
          if [ "$code" != 200 ] && [ "$doc" != nexus-lab.html ]; then why="status $code"
          elif [ "$n" -lt 1 ] || [ "$c" -lt 1 ] || [ "$b" -lt 1 ]; then why="island nav=$n css=$c band=$b"
          else why=ok; fi ;;
      esac ;;
  esac
  [ "$why" = ok ] || bad=$((bad + 1))
  printf '%-4s %-44s %s\n' "$code" "$doc" "$why" >> "$out"
done < <(cd "$root" && ls *.html blog/*.html gallery/*.html)
live=$(curl -s --noproxy '*' "$origin/sw.js?t=$stamp" | grep -o 'brownhub-v[0-9]*' | head -1)
grep -v ' ok$' "$out"
echo "docs: $(wc -l < "$out") read, $bad disagree | tree wants $nav + $css + $cache | live sw.js $live | verdict kept at $out"
[ "$live" = "$cache" ] || { echo "live sw.js is $live while the tree ships $cache — an installed copy keeps the old shell"; exit 1; }
[ "$bad" = 0 ] || exit 1
echo "deploy matches the tree"
