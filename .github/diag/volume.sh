#!/usr/bin/env bash
# TEMPORARY, SIG-1306 diagnostic: removed before the PR is ready.
# A probe on a small APFS disk image that is filled step by step, beside the same probe on the
# runner's own volumes. The image lives under the diagnostic directory and is detached at the end.
set +e
D="$DIAG_DIR"
S="$(cd "$(dirname "$0")" && pwd)"
mark() { echo "{\"k\":\"mark\",\"t\":$(node -p 'Date.now()'),\"m\":\"$1\"}" >> "$D/marks.jsonl"; }
IMG="$D/vol.dmg"
MNT="$D/mnt"
mkdir -p "$MNT"
{
  echo "== create"; hdiutil create -size "${DIAG_VOL_MB:-256}m" -fs APFS -volname sigildiag -ov "$IMG" 2>&1
  echo "== attach"; hdiutil attach "$IMG" -mountpoint "$MNT" -nobrowse -noverify -noautofsck 2>&1
  echo "== df"; df -k "$MNT"
  echo "== mount"; mount | grep sigildiag
} > "$D/vol.txt" 2>&1
cat "$D/vol.txt"
if ! mount | grep -q "$MNT"; then echo "volume not mounted"; mark vol-failed; exit 0; fi
trap 'touch "$D/stop-vol"; sleep 3; pkill -f "churn.mjs $MNT" ; hdiutil detach "$MNT" -force > /dev/null 2>&1; rm -f "$IMG"' EXIT

node "$S/probe.mjs" "$D/probe-vol.jsonl" "$D/stop-vol" "vol=$MNT" > "$D/probe-vol.out" 2>&1 &
sleep 5
free() { df -k "$MNT" | awk 'NR==2{print $4}'; }
fill_to() { # leave about $1 KB free
  local n=0
  for _ in 1 2 3 4 5 6; do
    local avail; avail=$(free)
    local want=$(( avail - $1 ))
    [ "$want" -le 0 ] && break
    dd if=/dev/zero of="$MNT/fill.$n" bs=1024 count="$want" 2>/dev/null
    n=$(( n + 1 ))
  done
  echo "after fill_to $1: $(df -k "$MNT" | awk 'NR==2{print "avail="$4" capacity="$5}')" | tee -a "$D/vol.txt"
}
PH="${DIAG_VOL_PH:-60}"
node "$S/churn.mjs" "$MNT/churn" 150 600 >> "$D/churn-vol.out" 2>&1 &
mark vol-empty;   sleep "$PH"
fill_to 20000; mark vol-free-20mb;  sleep "$PH"
fill_to 12000; mark vol-free-12mb;  sleep "$PH"
fill_to 8000;  mark vol-free-8mb;   sleep "$PH"
fill_to 6500;  mark vol-free-6500kb; sleep "$PH"
fill_to 5900;  mark vol-free-5900kb; sleep "$PH"
rm -f "$MNT"/fill.*; mark vol-freed; sleep "$PH"
echo "after rm: $(df -k "$MNT" | awk 'NR==2{print "avail="$4" capacity="$5}')" | tee -a "$D/vol.txt"
