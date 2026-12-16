#!/usr/bin/env bash
# SIG-1075 probe, round 3 (yarn 1): the candidate override, `yarn_ignore_scripts=false` in the environment plus `--use-yarnrc <file>`.
set -u
ROOT=$(mktemp -d)
echo "== yarn $(yarn --version) node $(node --version) on $(uname -s)"
mkdir -p "$ROOT/left/package"
echo '{"name":"left","version":"1.2.3","scripts":{"postinstall":"node x.js"}}' > "$ROOT/left/package/package.json"
echo "require('node:fs').writeFileSync('ran','yes');" > "$ROOT/left/package/x.js"
(cd "$ROOT/left" && tar -czf left-1.2.3.tgz package)
N=0
BASE=(PATH="$PATH" YARN_CACHE_FOLDER="$ROOT/yarncache" XDG_CONFIG_HOME="$ROOT/xdg" CI=true)
mk() { N=$((N+1)); D="$ROOT/c$N"; H="$D/home"; P="$D/pkg"; mkdir -p "$H" "$P/vendor"; cp "$ROOT/left/left-1.2.3.tgz" "$P/vendor/"
  echo '{"name":"ext","version":"1.0.0","dependencies":{"left":"file:./vendor/left-1.2.3.tgz"}}' > "$P/package.json"; }
ran() { [ -e "$P/node_modules/left/ran" ] && echo yes || echo no; }
go() { # label setup env variant-name variant-content
  local label="$1" setup="$2" envs="$3" vname="$4" vcontent="$5"
  mk; eval "$setup"
  local e=("${BASE[@]}" HOME="$H"); [ -n "$envs" ] && e+=($envs)
  local flags=""
  if [ "$vname" != none ]; then printf '%b' "$vcontent" > "$P/.sigil-yarnrc"; e+=(yarn_ignore_scripts=false); flags="--use-yarnrc .sigil-yarnrc"; fi
  (cd "$P" && env "${e[@]}" yarn install --production --no-lockfile --non-interactive $flags >"$D/out" 2>&1); local rc=$?
  printf '%-44s | %-8s | rc=%s | ran=%s\n' "$label" "$vname" "$rc" "$(ran)"
  [ $rc != 0 ] && head -3 "$D/out" | sed 's/^/      /'
}
SRC=(
 "none|:|"
 "home ignore-scripts true|echo 'ignore-scripts true' > \$H/.yarnrc|"
 "home --ignore-scripts true|echo '--ignore-scripts true' > \$H/.yarnrc|"
 "home --install.ignore-scripts true|echo '--install.ignore-scripts true' > \$H/.yarnrc|"
 "home all three forms|printf 'ignore-scripts true\n--ignore-scripts true\n--install.ignore-scripts true\n' > \$H/.yarnrc|"
 "home all three, env true|printf 'ignore-scripts true\n--ignore-scripts true\n--install.ignore-scripts true\n' > \$H/.yarnrc|yarn_ignore_scripts=true"
 "project ignore-scripts true|echo 'ignore-scripts true' > \$P/.yarnrc|"
 "project --ignore-scripts true|echo '--ignore-scripts true' > \$P/.yarnrc|"
 "project --install.ignore-scripts true|echo '--install.ignore-scripts true' > \$P/.yarnrc|"
 "env yarn_ignore_scripts=true|:|yarn_ignore_scripts=true"
 "npmrc + npm_config true|echo 'ignore-scripts=true' > \$H/.npmrc|npm_config_ignore_scripts=true"
)
VAR=(
 "none|"
 "plain|ignore-scripts false\\n"
 "cmd|--ignore-scripts false\\n"
 "install|--install.ignore-scripts false\\n"
 "all3|ignore-scripts false\\n--ignore-scripts false\\n--install.ignore-scripts false\\n"
)
for s in "${SRC[@]}"; do
  IFS='|' read -r l su se <<<"$s"; echo "--- $l"
  for v in "${VAR[@]}"; do IFS='|' read -r vn vc <<<"$v"; go "$l" "$su" "$se" "$vn" "$vc"; done
done
