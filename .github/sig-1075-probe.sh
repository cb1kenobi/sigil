#!/usr/bin/env bash
# SIG-1075 probe: how does a manager's ignore-scripts get set, and what beats it.
# usage: probe.sh yarn|pnpm
set -u
KIND=$1
ROOT=$(mktemp -d)
echo "== $KIND $($KIND --version) node $(node --version) on $(uname -s)"

# the dependency: a tarball whose postinstall writes `ran`
mkdir -p "$ROOT/left/package"
cat > "$ROOT/left/package/package.json" <<J
{"name":"left","version":"1.2.3","scripts":{"postinstall":"node x.js"}}
J
echo "require('node:fs').writeFileSync('ran','yes');" > "$ROOT/left/package/x.js"
(cd "$ROOT/left" && tar -czf left-1.2.3.tgz package)

CASE=0
# case <label> <user-config-setup-fn> <env assignments...> -- <install args...>
# setup fn is given $HOME and the project dir
fresh() {
  CASE=$((CASE+1))
  D="$ROOT/c$CASE"; H="$D/home"; P="$D/pkg"
  mkdir -p "$H" "$P/vendor"
  cp "$ROOT/left/left-1.2.3.tgz" "$P/vendor/"
  echo '{"name":"ext","version":"1.0.0","dependencies":{"left":"file:./vendor/left-1.2.3.tgz"}}' > "$P/package.json"
}
ran() { if [ -e "$P/node_modules/left/ran" ] || [ -e "$P"/node_modules/.pnpm/left@*/node_modules/left/ran ]; then echo yes; else echo no; fi; }

BASEENV=(HOME="$ROOT/h" PATH="$PATH" npm_config_cache="$ROOT/npmcache" YARN_CACHE_FOLDER="$ROOT/yarncache" XDG_CONFIG_HOME="$ROOT/xdg" XDG_DATA_HOME="$ROOT/xdgdata" XDG_CACHE_HOME="$ROOT/xdgcache" npm_config_store_dir="$ROOT/store" COREPACK_ENABLE_AUTO_PIN=0 CI=true)

# one measurement: source setup (shell snippet run with H, P set), env (array string), flags
measure() {
  local label="$1" setup="$2" envs="$3" flags="$4" extra="${5:-}"
  fresh
  eval "$setup"; eval "$extra"
  local envarr=("${BASEENV[@]}")
  envarr[0]="HOME=$H"
  # shellcheck disable=SC2206
  envarr+=($envs)
  local cfg=""
  if [ "$KIND" = yarn ]; then
    cfg=$(cd "$P" && env "${envarr[@]}" yarn config get ignore-scripts 2>&1 | tr '\n' ' ')
    out=$(cd "$P" && env "${envarr[@]}" yarn install --production --no-lockfile --non-interactive $flags 2>&1); rc=$?
  else
    cfg=$(cd "$P" && env "${envarr[@]}" pnpm config get ignore-scripts 2>&1 | tr '\n' ' ')
    out=$(cd "$P" && env "${envarr[@]}" pnpm install --prod --ignore-workspace --no-lockfile --config.auto-install-peers=false --ignore-pnpmfile --config.manage-package-manager-versions=false $flags 2>&1); rc=$?
  fi
  printf '%-36s | %-44s | cfg=%-12s | rc=%s | ran=%s\n' "$label" "[$flags $envs $extra]" "${cfg:0:12}" "$rc" "$(ran)"
  if [ "$rc" != 0 ] && [ -n "${VERBOSE:-}" ]; then echo "$out" | head -8; fi
  if [ "$rc" != 0 ]; then echo "$out" | head -4 | sed 's/^/      /'; fi
}

if [ "$KIND" = yarn ]; then
  SOURCES=(
    "none|:|"
    "home .yarnrc 'ignore-scripts true'|echo 'ignore-scripts true' > \$H/.yarnrc|"
    "home .yarnrc '--ignore-scripts true'|echo '--ignore-scripts true' > \$H/.yarnrc|"
    "home .yarnrc '--install.ignore-scripts true'|echo '--install.ignore-scripts true' > \$H/.yarnrc|"
    "home .npmrc ignore-scripts=true|echo 'ignore-scripts=true' > \$H/.npmrc|"
    "env npm_config_ignore_scripts=true|:|npm_config_ignore_scripts=true"
    "env yarn_ignore_scripts=true|:|yarn_ignore_scripts=true"
    "project .yarnrc '--ignore-scripts true'|echo '--ignore-scripts true' > \$P/.yarnrc|"
    "project .npmrc ignore-scripts=true|echo 'ignore-scripts=true' > \$P/.npmrc|"
  )
  OVERRIDES=(
    "|"
    "--ignore-scripts|"
    "--ignore-scripts=false|"
    "--ignore-scripts false|"
    "--no-ignore-scripts|"
    "--install.ignore-scripts=false|"
    "|npm_config_ignore_scripts=false"
    "|yarn_ignore_scripts=false"
    "|npm_config_ignore_scripts=false yarn_ignore_scripts=false"
    "||echo 'ignore-scripts false' > \$P/.yarnrc"
    "||echo '--install.ignore-scripts false' > \$P/.yarnrc"
    "||echo '--ignore-scripts false' > \$P/.yarnrc"
    "||echo 'ignore-scripts=false' > \$P/.npmrc"
  )
else
  SOURCES=(
    "none|:|"
    "home .npmrc ignore-scripts=true|echo 'ignore-scripts=true' > \$H/.npmrc|"
    "project .npmrc ignore-scripts=true|echo 'ignore-scripts=true' > \$P/.npmrc|"
    "env npm_config_ignore_scripts=true|:|npm_config_ignore_scripts=true"
    "env pnpm_config_ignore_scripts=true|:|pnpm_config_ignore_scripts=true"
    "all of them|echo 'ignore-scripts=true' > \$H/.npmrc; echo 'ignore-scripts=true' > \$P/.npmrc|npm_config_ignore_scripts=true pnpm_config_ignore_scripts=true"
  )
  OVERRIDES=(
    "|"
    "--ignore-scripts|"
    "--ignore-scripts=false|"
    "--config.ignore-scripts=false|"
    "--no-ignore-scripts|"
    "--config.ignore-scripts=false --config.dangerously-allow-all-builds=true|"
  )
fi

for s in "${SOURCES[@]}"; do
  IFS='|' read -r slabel ssetup senv <<<"$s"
  echo "--- source: $slabel"
  for o in "${OVERRIDES[@]}"; do
    IFS="|" read -r oflags oenv osetup <<<"$o"
    measure "$slabel" "$ssetup" "$senv $oenv" "$oflags" "$osetup"
  done
done
