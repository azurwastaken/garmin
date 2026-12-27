#!/usr/bin/env bash
# Until the branch has another commit, two hours and a half at most
for _ in $(seq 1 1125); do
  if git fetch --quiet --depth 1 origin probe/keys && [ "$(git rev-parse FETCH_HEAD)" != "$(git rev-parse HEAD)" ]; then
    git checkout --quiet --force FETCH_HEAD && git log -1 --format='%h %s' && exit 0
  fi
  sleep 8
done
echo 'nobody came'; exit 1
