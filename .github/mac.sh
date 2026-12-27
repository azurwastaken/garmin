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

# serve <checkout> <port>: its built server over made-up data of its own, and its password chosen
serve() {
  local root=$RUNNER_TEMP/invented-$2; rm -rf "$root"
  node test/invented.ts "$root"; mkdir -p "$root/session"
  (cd "$1" && PATH=$root:$PATH CLAUDE_CODE_OAUTH_TOKEN=made-up-token PORT=$2 HOST=localhost TZ=Europe/Paris HEALTH_THEME=refuge HEALTH_FEATURES=all \
    DATA_DIR=$root/data DATABASE_PATH=$root/garmin.db GARMIN_SESSION_PATH=$root/session/garmin.json WITHINGS_SESSION_PATH=$root/session/withings.json \
    PASSWORD_PATH=$root/session/password AUTH_DATABASE_PATH=$root/session/auth.db SETTINGS_PATH=$root/session/settings.json \
    nohup node src/server/main.ts > "$RUNNER_TEMP/server-$2.log" 2>&1 < /dev/null &)
  curl --silent --fail --retry 40 --retry-delay 1 --retry-all-errors "http://localhost:$2/healthz" < /dev/null
  curl --silent --show-error --output /dev/null --data "password=$PASSWORD&again=$PASSWORD" "http://localhost:$2/auth/setup" < /dev/null
}

# The bar and « Dis-moi » in Safari and Chrome themselves, the version online (3400) then this one (3401)
browsers() {
  swiftc .github/hand.swift -o "$RUNNER_TEMP/hand" 2>&1 | grep error | head
  mkdir -p "$OUT/browsers"
  local old=$RUNNER_TEMP/old
  if [ ! -d "$old/dist" ]; then
    mkdir -p "$old"; rsync -a --exclude .git --exclude dist --exclude ios ./ "$old/"
    cp .github/old/shell.css "$old/src/ui/styles/"; cp .github/old/refuge.css "$old/public/themes/"
    (cd "$old" && pnpm build > "$OUT/old-build.txt" 2>&1); said 'the version online built' $?
  fi
  serve "$old" 3400; serve . 3401
  for one in Safari 'Google Chrome'; do
    for port in 3400 3401; do
      name="${one##* }-$port"
      if [ "$one" = Safari ]; then
        open -a Safari "http://localhost:$port/login"; sleep 6
        osascript -e 'tell application "Safari" to activate' -e 'tell application "Safari" to set bounds of front window to {0, 25, 1024, 768}'
      else
        open -na 'Google Chrome' --args --no-first-run --no-default-browser-check --use-mock-keychain --disable-features=PasswordManagerOnboarding "--user-data-dir=$RUNNER_TEMP/chrome-$port" --window-position=0,25 --window-size=1024,743 "http://localhost:$port/login"; sleep 6
      fi
      sleep 1; screencapture -x "$OUT/browsers/$name-1-login.png"
      "$RUNNER_TEMP/hand" type "$PASSWORD"; sleep 4
      screencapture -x "$OUT/browsers/$name-2-home.png"
      "$RUNNER_TEMP/hand" pull 500 500 "$OUT/browsers/$name-3-pulled.png"
      "$RUNNER_TEMP/hand" down 500 500 "$OUT/browsers/$name-4-down.png"
      osascript -e "quit app \"$one\""; sleep 1
      [ "$one" = Safari ] || pkill -f "chrome-$port"
    done
  done
  said 'the browsers tried' $?
}

ready() { until [ -f "$RUNNER_TEMP/ready" ]; do sleep 1; done; }

sw_vers; xcodebuild -version | tail -1
rm -f "$RUNNER_TEMP/ready"
warm &
{ server; touch "$RUNNER_TEMP/ready"; } &
app && ready && fresh && LIMIT=420 try used -only-testing:HealthUITests
wait
browsers
said done
