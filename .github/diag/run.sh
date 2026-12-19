#!/usr/bin/env bash
# TEMPORARY, SIG-1306 diagnostic: removed before the PR is ready.
# Runs `pnpm coverage` with samplers beside it. Everything is written under $RUNNER_TEMP/diag.
# Roles by node version: 22 observes and counts file events, 24 observes only, 26 observes,
# counts and churns files after the tests. No root is used.
set +e
D="${DIAG_DIR:-$RUNNER_TEMP/diag}"
S="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$D"
rm -f "$D/stop"
export DIAG_DIR="$D"
export DIAG_DF="$TMPDIR:$GITHUB_WORKSPACE:$RUNNER_TEMP:$D/mnt:/"
mark() { echo "{\"k\":\"mark\",\"t\":$(node -p 'Date.now()'),\"m\":\"$1\"}" >> "$D/marks.jsonl"; }

{
  echo "== who"; id; hostname; echo "runner=$RUNNER_NAME os=$RUNNER_OS node=$(node -v) matrix=$DIAG_NODE"
  echo "== sw_vers"; sw_vers
  echo "== hw"; sysctl hw.ncpu hw.physicalcpu hw.memsize hw.model machdep.cpu.brand_string 2>&1
  echo "== dirs"; echo "TMPDIR=$TMPDIR"; echo "RUNNER_TEMP=$RUNNER_TEMP"; echo "WORKSPACE=$GITHUB_WORKSPACE"; echo "HOME=$HOME"
  echo "== df"; df -h "$TMPDIR" "$RUNNER_TEMP" "$GITHUB_WORKSPACE" "$HOME" 2>&1
  echo "== mount"; mount | grep -E 'apfs|hfs'
  echo "== diskutil"; diskutil info / 2>&1 | head -30; diskutil info "$TMPDIR" 2>&1 | grep -E 'Device Identifier|Volume Name|Mount Point|File System|Solid State|Device Location|Protocol' 
  echo "== spotlight"; mdutil -s / 2>&1; mdutil -s "$GITHUB_WORKSPACE" 2>&1
  echo "== fseventsd"; ps -axo pid,pcpu,rss,etime,state,command | grep -E '[f]seventsd'
  echo "== runner workers"; ps -axo pid,etime,command | grep -E '[R]unner\.(Worker|Listener)'
  echo "== sudo and log"; ls -la /System/Volumes/Data/.fseventsd 2>&1 | head -5
  echo "== uptime"; uptime
} > "$D/env.txt" 2>&1

mark start
node "$S/sample.mjs" "$D/sample.jsonl" "$D/stop" > "$D/sample.out" 2>&1 &
PIDS="$!"
mkdir -p "$GITHUB_WORKSPACE/.diag-probe"
node "$S/probe.mjs" "$D/probe.jsonl" "$D/stop" "tmpdir=${TMPDIR:-/tmp}" "workspace=$GITHUB_WORKSPACE/.diag-probe" "runnertemp=$RUNNER_TEMP" > "$D/probe.out" 2>&1 &
PIDS="$PIDS $!"
if [ "$DIAG_NODE" != "24" ]; then
  node "$S/counter.mjs" "$D/events.jsonl" "$D/stop" "runners=$(dirname "$(dirname "$(dirname "$RUNNER_WORKSPACE")")")" "tmpdir=${TMPDIR:-/tmp}" > "$D/counter.out" 2>&1 &
  PIDS="$PIDS $!"
fi
log stream --style compact --predicate 'process == "fseventsd"' > "$D/fseventsd-stream.log" 2> "$D/fseventsd-stream.err" &
LOGPID="$!"

sleep "${DIAG_QUIET:-60}"
mark tests
${DIAG_CMD:-pnpm coverage}
CODE=$?
mark after

if [ "$DIAG_NODE" = "26" ]; then
  for cycle in 1 2; do
    mark "quiet-$cycle"; sleep "${DIAG_PH:-40}"
    mark "churn300-$cycle"; node "$S/churn.mjs" "$D/churn" 300 "${DIAG_PH:-40}" >> "$D/churn.out" 2>&1
    mark "quiet2-$cycle"; sleep "${DIAG_PH:-40}"
    mark "churn3000-$cycle"; node "$S/churn.mjs" "$D/churn" 3000 "${DIAG_PH:-40}" >> "$D/churn.out" 2>&1
  done
  mark "quiet-final"; sleep 30
else
  mark "quiet-final"; sleep "${DIAG_TAIL:-90}"
fi
mark end

touch "$D/stop"
sleep 8
kill $PIDS $LOGPID 2>/dev/null
sleep 1
MINS=$(( ($(node -p 'Date.now()') - $(head -1 "$D/marks.jsonl" | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).t')) / 60000 + 3 ))
log show --last "${MINS}m" --info --predicate 'process == "fseventsd"' --style compact > "$D/fseventsd-show.log" 2> "$D/fseventsd-show.err"
echo "fseventsd log show: $(wc -l < "$D/fseventsd-show.log") lines, stream: $(wc -l < "$D/fseventsd-stream.log") lines"
head -c 600 "$D/fseventsd-show.err" "$D/fseventsd-stream.err"
echo "tests exit code $CODE"
node "$S/summarize.mjs" "$D"
exit $CODE
