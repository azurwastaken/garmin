#!/usr/bin/env bash
# browsers.sh <out>: the bar and « Dis-moi » in Safari and Chrome themselves, the version before (3400)
# then the corrected one (3401), a page pulled past its top and one scrolled down
OUT=$1; mkdir -p "$OUT"
within() { perl -e 'alarm shift; exec @ARGV' "$@"; }
swiftc .github/hand.swift -o "$RUNNER_TEMP/hand" 2>&1 | grep error
for which in old new; do
  port=$([ $which = old ] && echo 3400 || echo 3401)
  at=$RUNNER_TEMP/$which; rm -rf "$at"; cp -cR "$PWD" "$at"
  cp .github/$which/client.css "$at"/dist/client/assets/client-*.css
  cp .github/$which/refuge.css "$at/dist/client/themes/refuge.css"
  # This copy opens to anybody: nobody is there to type a password
  sed -i '' 's/const signedIn = .*/const signedIn = true/' "$at/src/server/gate.ts"; grep -c 'const signedIn = true' "$at/src/server/gate.ts"
  root=$RUNNER_TEMP/invented-$port; rm -rf "$root"; node test/invented.ts "$root"; mkdir -p "$root/session"
  (cd "$at" && PORT=$port HOST=localhost TZ=Europe/Paris HEALTH_THEME=refuge HEALTH_FEATURES=all \
    DATA_DIR=$root/data DATABASE_PATH=$root/garmin.db GARMIN_SESSION_PATH=$root/session/garmin.json WITHINGS_SESSION_PATH=$root/session/withings.json \
    PASSWORD_PATH=$root/session/password AUTH_DATABASE_PATH=$root/session/auth.db SETTINGS_PATH=$root/session/settings.json \
    nohup node src/server/main.ts > "$RUNNER_TEMP/server-$port.log" 2>&1 < /dev/null &)
done
for port in 3400 3401; do
  curl --silent --fail --retry 20 --retry-delay 1 --retry-all-errors "http://localhost:$port/healthz" < /dev/null 2> /dev/null
  curl --silent --output /dev/null --data 'password=made-up-only&again=made-up-only' "http://localhost:$port/auth/setup" < /dev/null
  curl --silent --output /dev/null --write-out "home %{http_code}\n" -H 'accept: text/html' "http://localhost:$port/" < /dev/null
done
tried() {
  within 10 screencapture -x "$OUT/$1-1-home.png"; echo "PROBE $1 seen $? at $SECONDS"
  within 15 "$RUNNER_TEMP/hand" pull 500 500 "$OUT/$1-2-pulled.png"; echo "PROBE $1 pulled $? at $SECONDS"
  within 15 "$RUNNER_TEMP/hand" down 500 500 "$OUT/$1-3-down.png"; echo "PROBE $1 down $? at $SECONDS"
}
# Neither draws anything for a while after it is first opened
warmed() { for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do sleep 3; within 10 screencapture -x "$RUNNER_TEMP/warm.png"; [ "$(stat -f %z "$RUNNER_TEMP/warm.png")" -gt "$1" ] && return; done; }
for port in 3400 3401; do
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --no-first-run --no-default-browser-check --use-mock-keychain "--user-data-dir=$RUNNER_TEMP/chrome-$port" \
    --window-position=0,25 --window-size=1024,743 "http://localhost:$port/" > /dev/null 2>&1 < /dev/null &
  chrome=$!; sleep 5; warmed 400000; sleep 3; tried "Chrome-$port"; kill $chrome; sleep 1
done
for port in 3400 3401; do
  within 20 open -a Safari "http://localhost:$port/"; echo "PROBE open $?"; sleep 5; warmed 400000; sleep 3; tried "Safari-$port"; killall Safari; sleep 2
done
exit 0
