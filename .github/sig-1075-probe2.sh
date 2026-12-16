#!/usr/bin/env bash
# SIG-1075 probe, round 2 (yarn 1): what `yarn config get ignore-scripts` says, and what beats a command-line-default `.yarnrc` line.
set -u
ROOT=$(mktemp -d)
echo "== yarn $(yarn --version) node $(node --version) on $(uname -s)"
mkdir -p "$ROOT/left/package"
echo '{"name":"left","version":"1.2.3","scripts":{"postinstall":"node x.js"}}' > "$ROOT/left/package/package.json"
echo "require('node:fs').writeFileSync('ran','yes');" > "$ROOT/left/package/x.js"
(cd "$ROOT/left" && tar -czf left-1.2.3.tgz package)
: > "$ROOT/empty.yarnrc"
echo 'ignore-scripts false' > "$ROOT/false.yarnrc"
echo '--ignore-scripts false' > "$ROOT/cmdfalse.yarnrc"
N=0
BASE=(PATH="$PATH" YARN_CACHE_FOLDER="$ROOT/yarncache" XDG_CONFIG_HOME="$ROOT/xdg" CI=true)
mk() { N=$((N+1)); D="$ROOT/c$N"; H="$D/home"; P="$D/pkg"; mkdir -p "$H" "$P/vendor"; cp "$ROOT/left/left-1.2.3.tgz" "$P/vendor/"
  echo '{"name":"ext","version":"1.0.0","dependencies":{"left":"file:./vendor/left-1.2.3.tgz"}}' > "$P/package.json"; }
ran() { [ -e "$P/node_modules/left/ran" ] && echo yes || echo no; }
# asked <label> <setup> <env> <flags>: config get stdout, then the install
case1() {
  local label="$1" setup="$2" envs="$3" flags="$4"
  mk; eval "$setup"
  local e=("${BASE[@]}" HOME="$H"); [ -n "$envs" ] && e+=($envs)
  local said; said=$(cd "$P" && env "${e[@]}" yarn config get ignore-scripts $flags 2>/dev/null | tr '\n' '~')
  (cd "$P" && env "${e[@]}" yarn install --production --no-lockfile --non-interactive $flags >"$D/out" 2>&1); local rc=$?
  printf '%-34s | %-52s | said=[%s] | rc=%s | ran=%s\n' "$label" "$flags $envs" "$said" "$rc" "$(ran)"
  [ $rc != 0 ] && head -3 "$D/out" | sed 's/^/      /'
}
SRC=(
 "none|:|"
 "home ignore-scripts true|echo 'ignore-scripts true' > \$H/.yarnrc|"
 "home ignore-scripts \"true\"|echo 'ignore-scripts \"true\"' > \$H/.yarnrc|"
 "home --ignore-scripts true|echo '--ignore-scripts true' > \$H/.yarnrc|"
 "home --install.ignore-scripts true|echo '--install.ignore-scripts true' > \$H/.yarnrc|"
 "env yarn_ignore_scripts=true|:|yarn_ignore_scripts=true"
 "home true, env false|echo 'ignore-scripts true' > \$H/.yarnrc|yarn_ignore_scripts=false"
 "project ignore-scripts true|echo 'ignore-scripts true' > \$P/.yarnrc|"
 "npmrc ignore-scripts=true|echo 'ignore-scripts=true' > \$H/.npmrc|"
)
FLAGS=(
 ""
 "--no-default-rc"
 "--use-yarnrc $ROOT/empty.yarnrc"
 "--use-yarnrc $ROOT/false.yarnrc"
 "--use-yarnrc $ROOT/cmdfalse.yarnrc"
)
for s in "${SRC[@]}"; do
  IFS='|' read -r l su se <<<"$s"; echo "--- $l"
  for f in "${FLAGS[@]}"; do case1 "$l" "$su" "$se" "$f"; done
  case1 "$l" "$su" "$se yarn_ignore_scripts=false" "--no-default-rc"
done
echo "--- is the registry kept?"
for f in "" "--no-default-rc" "--use-yarnrc $ROOT/empty.yarnrc" "--use-yarnrc $ROOT/false.yarnrc"; do
  mk; printf 'registry "http://rc.invalid/yarnrc/"\nignore-scripts true\n' > "$H/.yarnrc"; echo 'registry=http://rc.invalid/npmrc/' > "$H/.npmrc"
  r=$(cd "$P" && env "${BASE[@]}" HOME="$H" yarn config get registry $f 2>/dev/null)
  echo "registry with [$f] -> $r"
done
