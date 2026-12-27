#!/usr/bin/env bash
# One round: what it does is this commit's. Everything to bring back goes in $OUT
OUT=$RUNNER_TEMP/out; rm -rf "$OUT"; mkdir -p "$OUT"
exec > >(tee "$OUT/log.txt") 2>&1
start=$SECONDS; said() { echo "### $1 at $((SECONDS - start))s, exit ${2:-0}"; }
within() { perl -e 'alarm shift; exec @ARGV' "$@"; }
SIM='platform=iOS Simulator,name=iPhone 17 Pro,OS=26.5'
PASSWORD=made-up-only
export INVENTED=$RUNNER_TEMP/invented

# Three servers over the same made-up data, each at its hour of 26 December 2026 in Paris
HOURS='golden 3401 17:00
day 3402 13:00
night 3403 22:00'

server() {
  if [ ! -f "$RUNNER_TEMP/lights1" ]; then
    pkill -f src/server/main.ts; rm -rf dist
    pnpm install --frozen-lockfile > "$OUT/server-build.txt" 2>&1 && pnpm build >> "$OUT/server-build.txt" 2>&1; said 'server built' $?
    touch "$RUNNER_TEMP/lights1"
  fi
  pkill -f src/server/main.ts; sleep 1
  cp -R public/. dist/client/
  echo "$HOURS" | while read -r light port clock; do
    root=$RUNNER_TEMP/at-$light; rm -rf "$root"; mkdir -p "$root/data" "$root/session"
    tar xzf .github/invented.tgz -C "$root/data"
    wanted=$(TZ=Europe/Paris date -j -f '%Y-%m-%d %H:%M' "2026-12-26 $clock" +%s)
    CLOCK_SHIFT=$(((wanted - $(date +%s)) * 1000)) CLAUDE_CODE_OAUTH_TOKEN=made-up-token PORT=$port HOST=localhost TZ=Europe/Paris HEALTH_THEME=refuge HEALTH_FEATURES=all \
      DATA_DIR=$root/data DATABASE_PATH=$root/data/garmin.db GARMIN_SESSION_PATH=$root/session/garmin.json WITHINGS_SESSION_PATH=$root/session/withings.json \
      PASSWORD_PATH=$root/session/password AUTH_DATABASE_PATH=$root/session/auth.db SETTINGS_PATH=$root/session/settings.json \
      nohup node --import ./.github/clock.mjs src/server/main.ts > "$RUNNER_TEMP/server-$light.log" 2>&1 < /dev/null &
  done
  sleep 1
  echo "$HOURS" | while read -r light port clock; do
    curl --silent --show-error --fail --retry 40 --retry-delay 1 --retry-all-errors "http://localhost:$port/healthz" < /dev/null
    curl --silent --show-error --output /dev/null --data "password=$PASSWORD&again=$PASSWORD" "http://localhost:$port/auth/setup" < /dev/null
    curl --silent "http://localhost:$port/login" < /dev/null | grep -o 'data-light="[a-z]*"' | sed "s/^/PROBE server $light says /"
  done
  said 'servers up' $?
}

app() {
  xcodegen --quiet --spec ios/project.yml || return 1
  xcodebuild build-for-testing -project ios/Health.xcodeproj -scheme Health -destination "$SIM" -derivedDataPath "$RUNNER_TEMP/build" > "$OUT/build.txt" 2>&1
  local code=$?
  grep -E '(error|warning): |\*\* ' "$OUT/build.txt" | sed "s#$PWD/##g" | sort -u | head -80
  said 'app built' $code; return $code
}

try() {
  rm -rf "$RUNNER_TEMP/Health.xcresult"
  TEST_RUNNER_SERVER=http://localhost:3399 TEST_RUNNER_PASSWORD=$PASSWORD within "${LIMIT:-240}" xcodebuild test-without-building -parallel-testing-enabled NO -test-timeouts-enabled YES -default-test-execution-time-allowance 560 -project ios/Health.xcodeproj -scheme Health \
    -destination "$SIM" -derivedDataPath "$RUNNER_TEMP/build" -resultBundlePath "$RUNNER_TEMP/Health.xcresult" "$@" > "$OUT/test.txt" 2>&1
  local code=$?
  grep -E 'error: |Test Case .*(passed|failed)|PROBE|✔|✘|\*\* ' "$OUT/test.txt" | sed "s#$PWD/##g" | head -80
  said 'app tried' $code
  xcrun xcresulttool export attachments --path "$RUNNER_TEMP/Health.xcresult" --output-path "$OUT/pictures" > /dev/null
  tail -n 30 "$RUNNER_TEMP"/server-*.log > "$OUT/server.txt"
}

# A fresh one: since the round whose test runner died, the simulator paints no web page at all
xcrun simctl spawn booted log show --last 20m --predicate 'process CONTAINS "WebKit" AND (eventMessage CONTAINS[c] "crash" OR eventMessage CONTAINS[c] "GPU process" OR eventMessage CONTAINS[c] "terminated")' --style compact 2>/dev/null | tail -40 | cut -c1-260 > "$OUT/webkit.txt"
xcrun simctl shutdown 'iPhone 17 Pro' 2>/dev/null; xcrun simctl boot 'iPhone 17 Pro' && xcrun simctl bootstatus 'iPhone 17 Pro' -b > /dev/null; said 'simulator started anew' $?
server & app; built=$?; wait %2 2>/dev/null; wait
[ $built = 0 ] && LIMIT=540 try -only-testing:HealthUITests/ProbeUITests/test5Night -only-testing:HealthUITests/ProbeUITests/test6Golden -only-testing:HealthUITests/ProbeUITests/test7Day
said done
