#!/usr/bin/env bash
# One round: what it does is this commit's. Everything to bring back goes in $OUT
OUT=$RUNNER_TEMP/out; rm -rf "$OUT"; mkdir -p "$OUT"
exec > >(tee "$OUT/log.txt") 2>&1
start=$SECONDS; said() { echo "### $1 at $((SECONDS - start))s, exit ${2:-0}"; }
within() { perl -e 'alarm shift; exec @ARGV' "$@"; }
SIM='platform=iOS Simulator,name=iPhone 17 Pro,OS=26.5'
PASSWORD=made-up-only
export INVENTED=$RUNNER_TEMP/invented

server() {
  if [ -f "$RUNNER_TEMP/read" ] && curl -sf http://localhost:3399/healthz > /dev/null; then return; fi
  touch "$RUNNER_TEMP/read"; pkill -f src/server/main.ts; sleep 2
  [ -d dist ] || { pnpm install --frozen-lockfile > "$OUT/server-build.txt" 2>&1 && pnpm build >> "$OUT/server-build.txt" 2>&1; said 'server built' $?; }
  mkdir -p "$INVENTED/data" "$INVENTED/session"
  CLAUDE_CODE_OAUTH_TOKEN=made-up-token PORT=3399 HOST=localhost TZ=Europe/Paris HEALTH_THEME=refuge HEALTH_FEATURES=all DATA_DIR=$INVENTED/data DATABASE_PATH=$INVENTED/data/garmin.db \
    GARMIN_SESSION_PATH=$INVENTED/session/garmin.json WITHINGS_SESSION_PATH=$INVENTED/session/withings.json PASSWORD_PATH=$INVENTED/session/password \
    AUTH_DATABASE_PATH=$INVENTED/session/auth.db SETTINGS_PATH=$INVENTED/session/settings.json nohup node src/server/main.ts > "$RUNNER_TEMP/server.log" 2>&1 &
  curl --silent --show-error --fail --retry 30 --retry-delay 1 --retry-all-errors http://localhost:3399/healthz
  curl --silent --show-error --data "password=$PASSWORD&again=$PASSWORD" http://localhost:3399/auth/setup
  said 'server up' $?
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
  tail -40 "$RUNNER_TEMP/server.log" > "$OUT/server.txt"
}

xcrun simctl boot 'iPhone 17 Pro' 2>/dev/null &
server & app; built=$?; wait %2 2>/dev/null; wait
[ $built = 0 ] && LIMIT=240 try -only-testing:HealthTests && mkdir -p "$OUT/first" && mv "$OUT/test.txt" "$OUT/pictures" "$OUT/first/"
[ $built = 0 ] && LIMIT=640 try -only-testing:HealthUITests/ProbeUITests/test2Widget
said done
