#!/bin/sh
# SIGIL=<this repository, built> sh run.sh [rounds]
#
# The comparison, interleaved: each round runs sigil's frame, then Ink, Ink with
# incremental rendering, OpenTUI's test renderer and its CLI renderer, and prints
# the load average before and after, because a loaded machine moves the times and
# not the bytes or the allocation. Run it from a directory holding these files
# after `npm ci`, with node 26.10.0 on the PATH (nothing here checks it: OpenTUI wants
# 26.4 or later and npm only warns).
#
# NODE_ENV is cleared for the runs that have always been quoted, because React's
# development build is what an unset NODE_ENV selects and is a third of Ink's frame
# (SIG-926 measured its allocation, this its time); Ink is also run with it set to
# production, as a deployed app would be. sigil and OpenTUI do not read it.
set -eu
unset NODE_ENV
: "${SIGIL:?Set SIGIL to the repository root}"
rounds="${1:-3}"
load() { uptime | sed 's/.*load averages*: //'; }
round=1
while [ "$round" -le "$rounds" ]; do
  echo "=== round $round, load $(load)"
  node sigil-stress.mjs 2>&1 | grep -a '^sigil'
  node --no-warnings "$SIGIL/examples/system-monitor/stress/benchmark.js" --only stress --seconds 1 2>&1 |
    grep -aE '^  (frame|allocated) ' | sed 's/^  /sigil live: /'
  node ink-stress.mjs 2>&1 | grep -a '^ink'
  node ink-stress.mjs --incremental 2>&1 | grep -a '^ink'
  NODE_ENV=production node ink-stress.mjs 2>&1 | grep -a '^ink' | sed 's/^ink/ink production/'
  NODE_ENV=production node ink-stress.mjs --incremental 2>&1 | grep -a '^ink' | sed 's/^ink/ink production/'
  node --no-warnings ot-stress.mjs 2>&1 | grep -a '^opentui'
  node --no-warnings ot-stress.mjs --cli 2>&1 | grep -a '^opentui'
  echo "=== end round $round, load $(load)"
  round=$((round + 1))
done
