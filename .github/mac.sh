#!/usr/bin/env bash
# One round: what it does is this commit's. Everything to bring back goes in $OUT
OUT=$RUNNER_TEMP/out; rm -rf "$OUT"; mkdir -p "$OUT"
exec > >(tee "$OUT/log.txt") 2>&1
start=$SECONDS; said() { echo "### $1 at $((SECONDS - start))s, exit ${2:-0}"; }
within() { perl -e 'alarm shift; exec @ARGV' "$@"; }
PHONE=${PHONE:-iPhone 17 Pro} IOS=${IOS:-26.5}; export PHONE IOS
SIM="platform=iOS Simulator,name=$PHONE,OS=$IOS"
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
  curl --silent --show-error --fail --retry 150 --retry-delay 1 --retry-all-errors http://localhost:3399/healthz < /dev/null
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
  TEST_RUNNER_SERVER=http://localhost:3399 TEST_RUNNER_PASSWORD=$PASSWORD within "${LIMIT:-300}" xcodebuild test-without-building -parallel-testing-enabled NO -test-timeouts-enabled YES -default-test-execution-time-allowance 480 -project ios/Health.xcodeproj -scheme Health \
    -destination "$SIM" -derivedDataPath "$RUNNER_TEMP/build" -resultBundlePath "$RUNNER_TEMP/$name.xcresult" "$@" > "$OUT/$name.txt" 2>&1
  local code=$?
  grep -E 'error: |Test Case .*(passed|failed)|PROBE|✔|✘|\*\* ' "$OUT/$name.txt" | sed "s#$PWD/##g" | head -400
  said "$name tried" $code
  xcrun xcresulttool export attachments --path "$RUNNER_TEMP/$name.xcresult" --output-path "$OUT/$name" 2>&1 | tail -2
  tail -n 60 "$RUNNER_TEMP/server.log" > "$OUT/server.txt"
}

# The phone as new: erased, then started
warm() {
  local udid; udid=$(xcrun simctl list devices -j | python3 -c "import json,os,sys; print(next(d['udid'] for r, l in json.load(sys.stdin)['devices'].items() if r.endswith('iOS-' + os.environ['IOS'].replace('.', '-')) for d in l if d['name'] == os.environ['PHONE']))")
  xcrun simctl shutdown "$udid" 2> /dev/null; xcrun simctl erase "$udid"; said 'the phone is erased' $?
  xcrun simctl boot "$udid"; xcrun simctl bootstatus "$udid" > /dev/null 2>&1; said 'the phone is up' $?
}

# The phone as new: no app, nobody signed in
fresh() {
  xcrun simctl uninstall booted com.azurwastaken.health
  xcrun simctl keychain booted reset
}

ready() { until [ -f "$RUNNER_TEMP/ready" ]; do sleep 1; done; }

sw_vers | sed -n 2p; xcodebuild -version | tail -1
# wrote <name> <start> <end>: what the phone wrote then, of the app and of WebKit
wrote() {
  within 110 xcrun simctl spawn booted log show --start "$2" --end "$3" --style compact --info > "$RUNNER_TEMP/$1.all" 2>&1; said "the log $1 read, $(wc -l < "$RUNNER_TEMP/$1.all") lines" $?
  grep -E ' Health\[|com\.apple\.WebKit|ReportCrash|azurwastaken' "$RUNNER_TEMP/$1.all" | cut -c1-420 | head -9000 > "$OUT/$1.log"
}
rm -f "$RUNNER_TEMP/ready"
{ server; touch "$RUNNER_TEMP/ready"; } &
# The runner that would not start: the phone shut and started, then once more
again() {
  try "$@"
  if grep -q 'failed to launch' "$OUT/$1.txt"; then
    xcrun simctl shutdown all; xcrun simctl boot "$PHONE"; xcrun simctl bootstatus booted > /dev/null 2>&1; said 'the phone is up again' $?
    try "$@"
  fi
}
if app && ready; then
  fresh 2> /dev/null
  LIMIT=600 again keys -only-testing:HealthUITests/KeyboardTrial/testPage
  LIMIT=400 again side -only-testing:HealthUITests/SideTrial
  server; fresh 2> /dev/null
  LIMIT=500 again used -only-testing:HealthUITests/HealthUITests
fi
said done
