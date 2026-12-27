#!/usr/bin/env bash
# One round: what it does is this commit's. Everything to bring back goes in $OUT
OUT=$RUNNER_TEMP/out; rm -rf "$OUT"; mkdir -p "$OUT"
exec > >(tee "$OUT/log.txt") 2>&1
start=$SECONDS; said() { echo "### $1 at $((SECONDS - start))s, exit ${2:-0}"; }
within() { perl -e 'alarm shift; exec @ARGV' "$@"; }
SIM='platform=iOS Simulator,name=iPhone 17 Pro,OS=26.5'
PASSWORD=made-up-only

# The server of this commit, on 3399, over fresh made-up data
server() {
  local of; of=$(git rev-parse HEAD:src HEAD:public HEAD:pnpm-lock.yaml | tr '\n' ' ')
  if [ "$(cat "$RUNNER_TEMP/built" 2> /dev/null)" != "$of" ]; then
    rm -rf dist
    pnpm install --frozen-lockfile > "$OUT/server-build.txt" 2>&1 && pnpm build >> "$OUT/server-build.txt" 2>&1; said 'server built' $?
    echo "$of" > "$RUNNER_TEMP/built"
  fi
  pkill -f src/server/main.ts; sleep 1
  root=$RUNNER_TEMP/invented; rm -rf "$root"
  node test/invented.ts "$root"; said 'data made up' $?; mkdir -p "$root/session"
  PATH=$root:$PATH CLAUDE_CODE_OAUTH_TOKEN=made-up-token PORT=3399 HOST=localhost TZ=Europe/Paris HEALTH_THEME=refuge HEALTH_FEATURES=all \
    DATA_DIR=$root/data DATABASE_PATH=$root/garmin.db GARMIN_SESSION_PATH=$root/session/garmin.json WITHINGS_SESSION_PATH=$root/session/withings.json \
    PASSWORD_PATH=$root/session/password AUTH_DATABASE_PATH=$root/session/auth.db SETTINGS_PATH=$root/session/settings.json \
    nohup node src/server/main.ts > "$RUNNER_TEMP/server.log" 2>&1 < /dev/null &
  curl --silent --show-error --fail --retry 40 --retry-delay 1 --retry-all-errors http://localhost:3399/healthz < /dev/null
  curl --silent --show-error --output /dev/null --data "password=$PASSWORD&again=$PASSWORD" http://localhost:3399/auth/setup < /dev/null
  said 'server up' $?
}

errors() { grep -E '(error|warning): |\*\* ' "$1" | sed "s#$PWD/##g" | sort -u | head -80; }

app() {
  xcodegen --quiet --spec ios/project.yml || return 1
  xcodebuild build-for-testing -IDEBuildingContinueBuildingAfterErrors=YES -project ios/Health.xcodeproj -scheme Health -destination "$SIM" -derivedDataPath "$RUNNER_TEMP/build" > "$OUT/build.txt" 2>&1
  local code=$?
  errors "$OUT/build.txt"; said 'app built' $code; return $code
}

archive() {
  xcodebuild archive -project ios/Health.xcodeproj -scheme Health -destination 'generic/platform=iOS' -archivePath "$RUNNER_TEMP/Health.xcarchive" CODE_SIGNING_ALLOWED=NO > "$OUT/archive.txt" 2>&1
  local code=$?
  errors "$OUT/archive.txt"; said 'archived' $code; return $code
}

# try <name> <what xcodebuild takes>…: the tests of a bundle, their pictures in $OUT/<name>
try() {
  local name=$1; shift
  rm -rf "$RUNNER_TEMP/$name.xcresult"
  TEST_RUNNER_SERVER=http://localhost:3399 TEST_RUNNER_PASSWORD=$PASSWORD within "${LIMIT:-300}" xcodebuild test-without-building -parallel-testing-enabled NO -test-timeouts-enabled YES -default-test-execution-time-allowance 240 -project ios/Health.xcodeproj -scheme Health \
    -destination "$SIM" -derivedDataPath "$RUNNER_TEMP/build" -resultBundlePath "$RUNNER_TEMP/$name.xcresult" "$@" > "$OUT/$name.txt" 2>&1
  local code=$?
  grep -E 'error: |Test Case .*(passed|failed)|PROBE|✔|✘|\*\* ' "$OUT/$name.txt" | sed "s#$PWD/##g" | head -120
  said "$name tried" $code
  xcrun xcresulttool export attachments --path "$RUNNER_TEMP/$name.xcresult" --output-path "$OUT/$name" > /dev/null
  tail -n 60 "$RUNNER_TEMP/server.log" > "$OUT/server.txt"
}

warm() {
  xcrun simctl boot 'iPhone 17 Pro' 2> /dev/null
  xcrun simctl bootstatus 'iPhone 17 Pro' > /dev/null 2>&1; said 'the phone is up' $?
}

# The phone as new: no app, nobody signed in
fresh() {
  xcrun simctl uninstall booted com.azurwastaken.health
  xcrun simctl keychain booted reset
}

# The bar and « Dis-moi » in the Mac's own WebKit, the bar as it was then as it is, a trackpad then a mouse
bounce() {
  swiftc .github/bounce.swift -o "$RUNNER_TEMP/bounce" 2>&1 | grep -E 'error' | head -20
  mkdir -p "$OUT/bounce"
  for bars in WhenScrolling Always; do
    defaults write -g AppleShowScrollBars -string $bars
    within 60 "$RUNNER_TEMP/bounce" http://localhost:3399 "$OUT/bounce" "was-$bars" '@media (min-width: 600px) { :root .places { position: sticky; inset: 0 auto auto; } :root .shell { padding-top: 0; } }' < /dev/null 2>&1 | grep -E 'PROBE|rror'
    within 60 "$RUNNER_TEMP/bounce" http://localhost:3399 "$OUT/bounce" "is-$bars" '' < /dev/null 2>&1 | grep -E 'PROBE|rror'
  done
  said 'the bounce tried' $?
}

ready() { until [ -f "$RUNNER_TEMP/ready" ]; do sleep 1; done; }

sw_vers; xcodebuild -version | tail -1
rm -f "$RUNNER_TEMP/ready"
warm &
{ server; touch "$RUNNER_TEMP/ready"; bounce; } &
app && ready && fresh && try hosted -only-testing:HealthTests
wait
said done
