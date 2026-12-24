#!/usr/bin/env bash
# On the VPS, as root (fed by deploy/deploy.sh): backs up, pulls or builds, starts, waits until the
# app is healthy, shows its revision; back on the previous image when the new one isn't healthy.
#   deploy.sh <dir> [--build]
set -euo pipefail

dir=$1
build=false
if [[ "${2:-}" = --build ]]; then build=true; fi
cd "${dir}"
# The fork's public checkout, for --build
REPO=https://github.com/azurwastaken/garmin.git
BRANCH=jarvis
# Claude Code, which the server fetches from npm (its licence keeps it out of the image): the
# version, and each machine's sha512 as npm publishes it (base64 there, hex here for sha512sum)
# A new version is tried first with a file named in the text (`@/path`): it must stay unread
# (src/assistant/assistant.ts, CLAUDE_CODE_DISABLE_ATTACHMENTS)
CLAUDE_VERSION=2.1.355
CLAUDE_SHA512_X64=092ad78a603d990af70309687201ead99d25220131db7212aa5e37e115f2adb54255285c839516289734c218caf6be6baeab274c78cd57c9543c63a6eaefad8d
CLAUDE_SHA512_ARM64=80d3e87d6a7c6a4744f7f1246c85be284f886f594b7269856740dab6e5352d4e09c653e5558f2898de0ec6afc97e1ab352009aa3ae2ca5daf1cd008fde3ab16a

die() {
	printf 'deploy: %s\n' "$*" >&2
	exit 1
}

# The app's container, running or not (empty before the first deploy)
app_container() {
	docker compose ps -a -q app
}

app_running() {
	local running
	running=$(docker compose ps -q --status running app)
	[[ -n "${running}" ]]
}

# Up to 3 minutes for the healthcheck: the migrations run at boot
wait_healthy() {
	local container status i
	container=$(app_container)
	[[ -n "${container}" ]] || return 1
	for i in $(seq 90); do
		status=$(docker inspect --format '{{.State.Health.Status}}' "${container}")
		case ${status} in
			healthy) return 0 ;;
			unhealthy) break ;;
			# Still starting: asked again
			*) ;;
		esac
		[[ "${i}" -lt 90 ]] && sleep 2
	done
	printf 'deploy: the app is %s; its last lines:\n' "${status}" >&2
	docker compose logs --tail 30 app >&2
	return 1
}

show_revision() {
	local container
	container=$(app_container)
	docker inspect --format 'running {{index .Config.Labels "org.opencontainers.image.revision"}} ({{.Image}})' \
		"${container}"
}

# npm's package of Claude Code for this machine, checked before it is unpacked, into claude/; else
# why not, on stdout. The running app sees claude/ by a bind mount, so its files are replaced
# inside it, package.json last: a run cut short is done again by the next deploy
get_claude() {
	local machine arch sum file tmp=.claude-fetch
	machine=$(uname -m)
	case ${machine} in
		x86_64) arch=x64 sum=${CLAUDE_SHA512_X64} ;;
		aarch64) arch=arm64 sum=${CLAUDE_SHA512_ARM64} ;;
		*) echo "no package for ${machine}"; return 1 ;;
	esac
	{ rm -rf "${tmp}" && mkdir -m 700 "${tmp}"; } || { echo "no ${tmp}"; return 1; }
	curl -fsL --proto '=https' --connect-timeout 20 --max-time 900 -o "${tmp}/package.tgz" \
		"https://registry.npmjs.org/@anthropic-ai/claude-code-linux-${arch}/-/claude-code-linux-${arch}-${CLAUDE_VERSION}.tgz" ||
		{ echo "curl failed (exit $?)"; return 1; }
	printf '%s  %s\n' "${sum}" "${tmp}/package.tgz" | sha512sum --check --status ||
		{ echo 'its sha512 is not the one pinned'; return 1; }
	# Readable and runnable by the app's user (uid 1000)
	{ tar -xzf "${tmp}/package.tgz" -C "${tmp}" --no-same-owner package &&
		chmod -R a+rX "${tmp}/package" && mkdir -p -m 755 claude; } 2>/dev/null || { echo 'it does not unpack'; return 1; }
	for file in "${tmp}"/package/*; do
		if [[ "${file}" != */package.json ]]; then mv -f "${file}" claude/ 2>/dev/null || { echo 'it does not move'; return 1; }; fi
	done
	mv -f "${tmp}/package/package.json" claude/ 2>/dev/null || { echo 'it does not move'; return 1; }
}

# Once claude.env is there, and when claude/ holds another version or none; a failure is said and
# the deploy goes on with claude/ as it was: the version before, or none, which the app says
fetch_claude() {
	local why
	[[ -f claude.env ]] || return 0
	if grep -qsF "\"version\": \"${CLAUDE_VERSION}\"" claude/package.json; then return 0; fi
	why=$(get_claude) || printf 'deploy: Claude Code %s not fetched, %s: claude/ stays as it was\n' "${CLAUDE_VERSION}" "${why}" >&2
	rm -rf .claude-fetch
}

chmod 755 backup.sh
# The secrets owner-only: .env, and the files written by hand beside it when they are there (a
# token of claude.env lasts a year, and this machine may serve other sites)
for name in .env claude.env strava.env withings.env; do
	if [[ "${name}" = .env || -f "${name}" ]]; then chmod 600 "${name}"; fi
done
# Without a password the app offers /setup to whoever comes first
[[ -s session/password ]] || die "no session/password: run deploy/push-data.sh first"

previous=''
container=$(app_container)
if [[ -n "${container}" ]]; then previous=$(docker inspect --format '{{.Image}}' "${container}"); fi
# The migrations run at boot: this backup is the way back across a schema change
if app_running; then "${dir}/backup.sh" "${dir}"; fi
fetch_claude

if ${build}; then
	if [[ ! -d src/.git ]]; then git clone --branch "${BRANCH}" "${REPO}" src; fi
	git -C src pull --ff-only
	GIT_REVISION=$(git -C src rev-parse HEAD)
	export GIT_REVISION
	start=(up -d --build)
else
	docker compose pull
	start=(up -d --no-build)
fi

if docker compose "${start[@]}" && wait_healthy; then
	show_revision
	exit 0
fi

if [[ -n "${previous}" ]]; then
	printf 'deploy: rolling back to %s\n' "${previous}" >&2
	docker tag "${previous}" health-app:rollback
	if IMAGE=health-app:rollback docker compose up -d --no-build app && wait_healthy; then
		show_revision
		printf 'deploy: rolled back; the new image is not running\n' >&2
	fi
fi
exit 1
