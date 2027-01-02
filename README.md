<div align="center">

# 🩺 health

**Your health data, on your own server.**
Garmin Connect synced into SQLite, a small web app to look at it, and an MCP that lets Claude read
it and write workouts to your watch.

[![CI](https://github.com/vafanassieff/health/actions/workflows/ci.yml/badge.svg)](https://github.com/vafanassieff/health/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Effect](https://img.shields.io/badge/Effect-4-000000)
![API](https://img.shields.io/badge/API-MCP%20%C2%B7%20OpenAPI-6366f1)
![SQLite](https://img.shields.io/badge/SQLite-node%3Asqlite-003b57?logo=sqlite&logoColor=white)

</div>

---

## ✨ What it does

|     |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 🔄  | **Syncs Garmin Connect by itself.** Logs in like the mobile app (SSO + MFA), keeps only its tokens, and pulls activities, sleep, HRV, readiness, weigh-ins and the calendar every hour, or at once when Claude asks. The whole history on demand.                                                                                                                                                                                                                                                                                                                                                                                               |
| 🧭  | **The day at a glance.** The home page opens on a lake in the light of the hour: a coach's sentence, the one thing to do now, the night in four figures, what is planned, what to remember, the week. The same day also comes as a 24-hour dial or as a thread of moments, as you choose. Behind it five places (the day, the sport, the meals, the health, what is ahead), each page opening on one sentence and the figure that matters. Seven themes: refuge (a lake among the firs, the default), aurora and hologram, always dark, and classic, paper, pastel and track, each light and dark.                                              |
| 💬  | **One field to tell it anything.** « Dis-moi », on every page: a sentence, a photo or a question. Claude sorts it into a meal, a coffee, a pain, a thing to remember, a day ill or away, a goal's day or its result, a note, or answers from your own data. You see what it understood before anything is kept, and take it back in one tap.                                                                                                                                                                                                                                                                                                    |
| 📅  | **The week as a coach reads it.** The seven days as blocks: done, planned, missed, added. The hours against your usual ones, and one change for next week, moved on the watch's calendar once you say yes.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ⚖️  | **Withings weigh-ins too.** Connect a Withings scale once (OAuth): its weight, fat, muscle, water, bone mass and visceral fat land in the same `body` table every hour, on a loop of their own.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 🚴  | **Activities sent to Strava.** Connect Strava once (OAuth, the upload right only): each activity's own FIT file goes there minutes after the watch synced, the breathing and meditation sessions kept off, which Garmin Connect's own link can't do.                                                                                                                                                                                                                                                                                                                                                                                            |
| 🤖  | **An MCP for Claude.** 75 tools: list and compare runs, the morning's verdict and what to do today, the days you are ill, injured or away, sleep advice, training load, the planned workouts, your notes, the pains pinned on the body map, your races and their plans, the nutrition plan, the weight trend and the peak weight, your measurements, your supplements, the strength programme and its sessions, your caffeine, your meals, your food diary, your blood tests, what you must remember, your goals, how far you have come, what you tell about yourself, your seasons, what you try on yourself, and read-only SQL on everything. |
| 🏃  | **Workouts on the watch.** Claude creates, schedules, moves and deletes structured workouts: paces like `"6'05/km"`, HR in bpm, repeat groups, strength circuits from Garmin's catalog. Every write has a dry run.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 🍽️  | **A food diary in ten seconds.** A photo of the plate or of the label, or a sentence: Claude names each food, its weight and its values per 100 g, the app does the arithmetic, you correct and add. Or a pack's bar code: its values from Open Food Facts, for you to check. What is left of the day's target, and the usual foods in one tap.                                                                                                                                                                                                                                                                                                 |
| 🩸  | **Blood tests, read with you.** The lab's PDF or its photos, copied line by line and checked by you before anything is kept: what is out of the lab's range, what really changed since the last test (past the marker's normal variation), what can distort it (a hard session, an illness, biotin) and what to ask the doctor. Never a diagnosis.                                                                                                                                                                                                                                                                                              |
| 🧠  | **A box for what must not be forgotten.** A line, a thing: « dentiste mardi 14h » gets its date by itself, what is due today or late comes up on the home page, the rest is found by a search.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 🎯  | **Goals, and whether they hold.** Write what you want to change: Claude proposes three methods, you take one. An action can have a dose, and a short version for the bad days (45 minutes, 10 at least). The app measures it day by day, from your own data when it can (steps, bedtime, meals logged), else from what you tick, note or time, counts the weeks held in a row, and says to keep going, to ask a little more or less, to adapt the weakest action or to try another method.                                                                                                                                                      |
| 🌙  | **An evening check-in.** From six in the evening, what is left of the day on one sheet: the goals' actions to tick, their short version, the timer. Then why the week was lost, asked at most once a week; when to go to bed and what tomorrow holds; a sentence for the journal, if you want. Past midnight it still speaks of the day that ends.                                                                                                                                                                                                                                                                                              |
| 🔔  | **A coach that speaks first, if you let it.** Off until you turn it on. A reminder when the morning's check changes the day's session, when a goal you put in front has no day left to spare, when something is left to tick in the evening; or a draft it prepares, the session moved to another day, that your tap alone applies. So many a day and no more, silent at night: in the app, as a notification, or to your own ntfy server.                                                                                                                                                                                                      |
| 🏔️  | **How far you have come, domain by domain.** A level from 1 to 10 for each goal, for your endurance, your strength and your recovery, each on its own, worked out from the days recorded, with what the next one asks in a sentence. Your records, and six rare feats that no click earns.                                                                                                                                                                                                                                                                                                                                                      |
| 🧩  | **One API, two faces.** One list of tools serves the MCP (`/mcp`) and REST with its OpenAPI document (`/api`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| 🫀  | **A 3D body map.** Click a 3D anatomical model (the whole body, head to toes) exactly where it hurts: the pain goes to your journal with its structure, and Claude reads it back (`body_history`) to triage it.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 🎛️  | **Only what you use.** The core is the dashboard, the runs, the activities, sleep and the watch. Everything else (the morning verdict, the journal, the body map, the sleep analysis, caffeine, races, nutrition, strength, blood tests, the memory, the goals) is an optional part, off until you turn it on in `/settings`: its pages, its links and its MCP tools come and go with it.                                                                                                                                                                                                                                                       |
| 🔐  | **Private by design.** One password, or OAuth 2.1 for MCP clients. Raw files and SQLite on your disk, never in git; every secret in its own 0600 file.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

TypeScript and [Effect](https://effect.website) end to end, and nothing else: the server is
Effect's HTTP router, the MCP Effect's own, the pages Effect UI (rendered on the server, brought
alive in the browser), the data `effect/sql` on `node:sqlite`. Node runs the sources as they are;
only the browser's bundle is built. FIT files go through Garmin's own FIT SDK.

## 🏗️ How it works

```mermaid
flowchart LR
  watch["⌚ Watch"] -- syncs --> connect["Garmin Connect"]
  connect -- "SSO + MFA, every hour" --> raw[("data/<br/>raw files")]
  zip["GDPR export zip"] -- "pnpm backfill" --> raw
  raw -- "ingest (FIT SDK)" --> db[("SQLite")]
  db --> web["🌐 Web app"]
  db --> api{{"the tools"}}
  api --> mcp["🤖 /mcp"]
  api --> rest["📖 /api (OpenAPI)"]
  mcp -- "create_workout, create_course…" --> connect
```

- **Raw files are the source of truth.** The FIT files and Garmin Connect's JSON stay on disk.
  The database can always be rebuilt from them (`pnpm ingest --rebuild`).
- **The app owns the Garmin account.** You log in once on `/garmin` (email, password, MFA code).
  The access token is refreshed before it expires. If Garmin ever refuses the session, the web
  app and the MCP say so.
- **Writes go straight to Garmin.** After a write, the calendar months it touched are fetched
  again, so `planned_workouts` reads back exactly what the watch gets.

## 🚀 Quick start

One image, `ghcr.io/vafanassieff/health`, with two volumes. It holds health data, so run it on a
private network (Tailscale, say), behind a reverse proxy that terminates TLS.

```yaml
health:
  image: ghcr.io/vafanassieff/health:latest
  restart: unless-stopped
  volumes:
    - ./health/data:/data # raw files, SQLite
    - ./health/session:/session # Garmin tokens, password hash, OAuth database, settings
  environment:
    TZ: Europe/Paris
```

1. **Create both directories**, owned by uid 1000, in 0700. The app creates every file 0600.
2. **Open `/setup` right away** and choose the app's password. Until then, whoever opens the
   app first chooses it.
3. **Log Garmin in** on `/garmin`: email, password, then the MFA code Garmin sends. The first sync
   starts at once. From a terminal instead:
   `docker exec -it <container> node src/garmin/cli.ts login`.
4. **Fetch the history**, either way:
   - the "whole history" button on `/garmin`, or
     `docker exec <container> node src/garmin/cli.ts sync --since all`;
   - Garmin's export zip dropped into `data/import/`, then
     `docker exec <container> node src/export.ts /data/import/<export>.zip`.

Every push to `main` that passes CI pushes `:latest` and `:<sha>`.

## 🛰️ Deploy to a VPS

[`deploy/`](deploy/README.md) moves a Mac's install to an Ubuntu or Debian VPS: a compose file
with Caddy for HTTPS on your domain (or Tailscale only), and scripts run from the Mac that
bootstrap the VPS, copy the data and the session over ssh, deploy with a rollback, and back up
every night.

## ⚖️ Connect Withings (optional)

1. **Create a developer app** on [developer.withings.com](https://developer.withings.com/dashboard/)
   (the free public API). Its callback is the app's `/withings/callback`, exactly as `/garmin`
   shows it (`https://health.example.com/withings/callback`).
2. **Give the server its id and secret:** `WITHINGS_CLIENT_ID` and `WITHINGS_CLIENT_SECRET`.
   Without them, Withings stays off.
3. **Connect** on `/garmin` ("Connecter Withings"), and allow it on Withings' page. The whole
   history comes at the first sync, then the recent months every hour.

Only the tokens are kept, in their own file (`WITHINGS_SESSION_PATH`, 0600). Each weigh-in is a
`body` row with `source = 'WITHINGS'`; a weigh-in the scale could not attribute (someone else on
it) is left out.

## 🚴 Send to Strava (optional)

The app can send the watch's activities to Strava itself, in place of Garmin Connect's own link,
which sends everything (breathing sessions too).

1. **Create an API application** on [strava.com/settings/api](https://www.strava.com/settings/api).
   Its « Authorization Callback Domain » is the app's host, exactly as `/garmin` shows it
   (`health.example.com`).
2. **Give the server its id and secret:** `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET`. Without
   them, Strava stays off.
3. **Connect** on `/garmin` ("Connecter Strava"), and allow the upload on Strava's page.
4. **Cut Garmin Connect's own link to Strava** (its connected apps), or Garmin still sends
   everything.

Every 10 minutes the app asks Garmin for its newest activity and syncs it when it is new, then
sends each activity started since the connection, its original FIT file, once: all but breathwork
and meditation. Each one sent leaves a record in `data/strava/<activityId>.json` (sent, already on
Strava, or refused). Only the tokens are kept, in their own file (`STRAVA_SESSION_PATH`, 0600).

## 🥗 Read the Yazio diary (optional)

Yazio has no API for other apps: this one logs in as Yazio's own mobile app does (its API v15, as
reverse-engineered by [juriadams/yazio](https://github.com/juriadams/yazio)), so it may break the
day Yazio changes it.

1. **Turn `nutrition` on** in `/settings`: the diary is part of it.
2. **Log in** on `/garmin` ("Se connecter à Yazio") with the Yazio account's email and password.
   They go to Yazio once, for its tokens: neither is kept. An account made with Google or Apple
   has no password: set one in Yazio first.

Every 30 minutes the app asks Yazio for its totals of each day of the last 90 days, then fetches
the entries of the days that changed (products, recipes and quick entries, with what each amount
holds) into `data/yazio/YYYY/<day>.json`, the `food` table, beside the app's own diary. `/repas` shows
what you ate against the day's target; `nutrition_today` gives it to Claude. Only the tokens are kept, in their own file
(`YAZIO_SESSION_PATH`, 0600).

## 📸 Let Claude read a photo or a lab report (optional)

« Dis-moi », the food diary, the blood tests, the goals and the trials can ask Claude. The app runs
Claude Code, Anthropic's own program, signed in with your own Claude subscription: no API key, no price per
photo, the limits of your plan. Anthropic keeps every right on it, so the image does not carry it:
your server fetches it.

1. **Make a token** on your computer, with a Pro or a Max plan: `claude setup-token`. It lasts a
   year.
2. **Give it to the server:** `CLAUDE_CODE_OAUTH_TOKEN`. Without it nothing is ever asked: the pages
   say so, everything can be typed by hand, and Claude's own app fills the same data through the MCP.
3. **Give it the program**, in a folder mounted at `/opt/claude` (`arm64` in place of `x64` on an ARM
   server; `deploy/deploy.sh` does it by itself on a VPS):

   ```sh
   mkdir -p health/claude
   curl -fsS https://registry.npmjs.org/@anthropic-ai/claude-code-linux-x64/-/claude-code-linux-x64-2.1.355.tgz |
     tar -xz --strip-components=1 -C health/claude
   # and in the compose file, under volumes: - ./health/claude:/opt/claude:ro
   ```

Nothing leaves before you press a button, and the sentence beside it says what does: what you wrote,
the photo, your goals and, for a question, how they go, your nights, sessions, meals, weight, pains,
an illness or an injury noted, notes and all you keep about yourself (« Dis-moi »), a photo or what
you wrote (the diary), the report (a blood test, with your name if it is on it), a test's values and
what can distort them (its reading), a goal, its figures, its methods and what you keep about
yourself but your health (the plans), your nights and your caffeine as counts and averages, your
goals, their actions and why some were missed, your trials (the ideas of a trial). Claude only
proposes: what it read is shown, corrected and saved by you. The app keeps neither the photo nor the
PDF. Anthropic keeps an
exchange 30 days, or 5 years when your account allows training
([its page](https://code.claude.com/docs/en/data-usage),
[the setting](https://claude.ai/settings/data-privacy-controls)). Each question is a program of its
own, without a tool nor the app's files, stopped after 2 minutes.

## ⛅ The weather of a run (optional)

With a run or a walk still to do outside, the home page can say the three hours ahead: temperature,
rain, wind, air, and the pollen once it is high. Turn it on in `/settings` (« Météo sur l'accueil »,
with the `today` part on): that tap alone asks the browser where you are, and the page rounds the
position to 0.05°, a few kilometres, before anything leaves the device. The server keeps that point,
out of its backups, until you turn it off.

It asks [Open-Meteo](https://open-meteo.com) (no key, no commercial use) when the home page is opened,
and keeps the answer three hours. The rounded place, a generic name and the server's address are all
Open-Meteo sees, kept 90 days in its logs ([its terms](https://open-meteo.com/en/terms)). The figures
are [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), the air and the pollen from
[Copernicus (CAMS)](https://atmosphere.copernicus.eu/).

## 🔔 Let the coach speak first (optional)

« Le coach », in `/settings`, off at first and there once the morning's check or the goals are on.
Every 15 minutes the app works out what is worth a word now, says it once, and writes that it did
before anything leaves: a server that stops loses a message, and never sends one twice. You choose
how many a day, the quiet hours, and by which way:

- **In the app**: the message waits on the home page. Nothing leaves.
- **Notifications on this device**: each browser is asked on its own, under a note that says who
  relays them. The words leave sealed for that browser (Web Push); Apple's, Google's or Mozilla's
  relay sees when one leaves and from which server, never what it says. It also reads the message's
  `TTL`, the time it may be kept, which can tell when your quiet hours begin, and this software's
  public page, the contact it asks for. On an iPhone, Health must be on the home screen, added from
  Safari.
- **Your own [ntfy](https://docs.ntfy.sh) server**: the whole address of a topic
  (`https://ntfy.example/my-coach`, with `?auth=…` when it asks for a login). It reads the words,
  and is never told where the app is.

A message holds the morning's colour, a session's kind and length, or an action's own words and its
count: never a measure, a pain, an illness or a note. The choices, the browsers and the key that
signs are in `coach.json`, beside the password (0600); when and how each message went, never its
words, in `data/proactive-log.json`, for seven days, the morning's with its session's number in the
calendar and whether you kept it that day. « Coupé » forgets the browsers too: the way out for a lost
phone.

## 🤖 Connect Claude

```sh
claude mcp add --transport http health https://health.example.com/mcp
claude mcp login health   # the browser opens /authorize: allow it
```

Claude Code finds the app's OAuth server by itself and keeps its own tokens. `/access` lists the
apps you allowed and revokes any of them. You can also pass the app's password as a bearer
token: `--header "Authorization: Bearer <password>"`.

A tool of an optional part is listed only while that part is on (see below): 18 tools on a fresh
install, 75 tools with everything on.

The server tells every client who it serves (a staff for one endurance athlete), to reply in
French on Paris time, to read before it writes and to agree with you before any write to Garmin
or a plan, and where a morning or a weekly review starts. Each tool's description stays short
(600 characters at most); the long reference texts ship once, on demand, through `guide`, whose
topics follow the parts that are on, like the tools.

<details>
<summary><b>The 75 tools</b></summary>

**Your data (read-only)**

- `guide`: the long reference texts, one topic per call: the data model and SQL tips, the
  workouts, the sync, and the topics of the parts that are on (the morning, sleep, nutrition,
  supplements, strength, races, goals, the progression, the experiments, caffeine, pains).
- `list_activities` (a page at a time: `limit` and `offset`), `get_activity` (laps, zones, km
  splits; the route's polyline if asked), `compare_runs`.
- `morning_check`: the home page's morning, the same answer: the night's verdict (green,
  orange or red, and why), last night's sleep, the 7-night debt and tonight's bedtime, the pains of
  3/10 or more over 7 days with their trend, the status period, today's and tomorrow's sessions
  (easy, quality, long or strength) and the decision: do the plan, a lighter version, an easy
  30' instead, or rest and the day to move it to (the rules: `guide morning`,
  `src/morning/decision.ts`).
- `daily_readiness`, with 28-day baselines (90 days at most: a longer window is read at 90, and
  the answer says so).
- `sleep_insights`: what your own nights say, over 30, 90 (default) or 365 nights or all of
  them. Recovery (score, HRV, resting HR, body battery, readiness) by the time you fell asleep
  and by how long you slept, with n and a 95 % interval, nothing under 5 nights. The window it
  points to: up at your weekday wake time, asleep the sleep where the score levels off before it.
  The regularity and the weekend's shift, the 7-night debt, tonight's target, and the nights your
  notes tag (supplements, alcohol) or your supplements begin, one row a night. Tonight's dinner
  (done 2 h before tonight's target, then breakfast 12 h later) and tomorrow's daylight (10-20 min
  in the hour after waking), and, from the meals you log, the nights by the gap from dinner to
  sleep (under 2 h, 2-3 h, 3 h and more) and each night's overnight fast. The nights by the
  training load of the day before (none, under 100, 100-200, 200 and more). Associations, never
  causes.
- `weekly_load`: acute and chronic load (104 weeks at most, said like `daily_readiness`'s).
- `planned_workouts`.
- `sync_status`: the Garmin session, the last syncs, how fresh the data is.
- `schema` and `sql`: one read-only SQLite statement per call. It is enforced by SQLite itself
  (read-only connection, `query_only`, an authorizer that only allows reads) and runs in its own
  process, killed after 30 s.

**The sync**

- `sync_now`: a sync now rather than at the next hourly run, to read a run just synced from the
  watch. It wakes the server's own Garmin and Withings loops (as « Synchroniser maintenant » on
  `/garmin` does, never a second sync process), waits for the Garmin sync to end (2 minutes at
  most, `timeout_s`), then answers as `sync_status` plus how the wait ended: completed (with the
  run's outcome), timed out (the run goes on in the background), or logged out (log in again at
  `/garmin`). A sync already running is waited for, none stacked after it.

**Your journal**

- `log_note`: a note in your words (a pain, how a run felt, a meal), on a day. One file each in
  `data/journal/`, shown on the home page for 14 days, in the `journal` table for the SQL. A pain
  can carry a `body`: the structure of the anatomy model (e.g. `vastus_lateralis_r`), its side,
  the point clicked, the intensity 0-10, its kind, when it hurts and since when. It is checked
  against the model's catalog when written.
- `journal`: the notes of the last days (30 by default), newest first, the pains or the plain
  notes alone if asked.
- `delete_note`: one note logged by mistake, by its time: its file, then its row, and that day's
  notes read back. A wrong pain stops driving the strength regressions.
- `body_history`: the pains pinned over a period, with their structures' French, English and
  Latin names, and per structure its intensity note by note, in day order, and its trend.
- `set_status`: a period you are ill, injured, travelling or on holiday (from, to or until further
  notice, a note), one file each in `data/status/`; the same first day and kind again rewrites
  it. `morning_check` reads it: ill rests every session, injured stops running, and
  `schedule_strength` skips the days either covers. `status` lists them, `delete_status` removes
  one set by mistake.

**Your caffeine** (one file per drink in `data/caffeine/`, the `caffeine` table for the SQL)

- `log_caffeine`: a drink and its time ("un double expresso à 15h"), its mg from a cited catalog
  (double long 150, espresso 63, filtre 95, thé noir 47…) or given. « Dis-moi » and `/cafe` log the
  usual ones in one tap, and the last tap can be undone.
- `delete_caffeine`: one intake logged by mistake, by its time: its file, then its row.
- `caffeine_today`: today's, or another day's, total against EFSA 2015's limits (400 mg a day,
  200 mg at once), the caffeine in the body now and at bedtime (an estimate: a 5 h half-life), and the
  cut-off for the last coffee (a 95 mg coffee down to 25 mg by bedtime), beside the 8.8 h rule of
  Gardiner et al. (2023). Bedtime is tonight's from `sleep_insights`, 23:30 while the nights are too
  few; it says which. And last night against 6.5 h: after a short one, from the second drink, the
  card warns of the short night → coffee → late bedtime loop and how to break it.
- `caffeine_vs_sleep`: per night, the caffeine left at sleep onset and the last intake, against the
  sleep score, HRV, resting HR and deep sleep; nights over 50 mg against the others once there are
  10 of each. An association, never a cause. `/analyses` shows it beside the other analyses (`/cafe`
  while the `sleep` part is off).

**Your meals** (one file per meal in `data/meals/`, the `meals` table for the SQL)

- `log_meal`: when you ate and which meal (breakfast, lunch, snack, dinner), now or at a time
  ("j'ai dîné à 20h30"); only when, not what. The /sleep page's « J'ai dîné » logs a dinner in one
  tap. `sleep_insights` reads them.
- `delete_meal`: one meal logged by mistake, by its time: its file, then its row.

**Your food diary** (one file a day in `data/food/`, the `food` table for the SQL)

- `log_food`: what you ate, each food with its grams and its values per 100 g, in a meal of today or
  of a past day; the app works out what the helping holds.
- `delete_food`: one food logged by mistake, by its id (`nutrition_today` lists the day's). A food of
  Yazio's is not the app's to delete.

**Your blood tests** (`data/blood.json`, read on each call)

- `blood_tests`: a test, the latest by default: each value against the range the lab printed, its
  change since the last test and whether it is past the marker's normal variation (EuBIVAS 2022 and
  the 2014 biological variation database, as reference change values), what can distort it from your
  own data (a strength session, a long run, an illness, biotin, creatine), and the values a lab would
  telephone a doctor for (Royal College of Pathologists, G158 v2, 2026).
- `log_blood_test`: a report's values, with their units and their printed bounds. A second report of
  the same day completes it.
- `delete_blood_test`: one test, by its day.

**Your memory** (`data/memory.json`, read on each call)

- `remember`: one thing a line. A date said in French (« mardi 14h », « le 5 », « dans deux
  semaines ») is read by itself.
- `memories`: what is late, due today, to come, undated or done, or what a search finds.
- `change_memory`, `delete_memory`: its words, its date, done or not; forgotten for good.
- `profile`: what the app keeps about you for good (`data/profile.json`): your week, your equipment, how
  you eat and train, what you aim for, your health, what worked for you.
- `save_profile_fact`: one more, proposed: it waits in the app until you keep it, and nothing reads it
  before.
- `delete_profile_fact`: one fact, erased.

**Your goals** (`data/goals.json`, read on each call)

- `goals`: each goal with its measure and its milestones, the method followed, its actions, their
  adherence over 7 and 28 days, how much was done of what was asked, the weeks held in a row, the
  verdict (too early, not enough data, it holds, adapt this action, change the method), the one thing
  to do next (why a week was lost, what to try for seven days, how it went, a step of a dose), where
  the pace leads by its date, and the methods already tried.
- `save_goal`: a goal, its reason, its date, its measure and its next step, whether it needs the
  body, whether it is in front or only kept up; reached, dropped, or open again.
- `save_milestone`: a first result on the way to it, its date, the day it was reached.
- `start_method`: the method agreed with you, one to three actions, each with its cue, its times a
  week and how much it asks (45 min, 10 on a bad day) or, when the app's data can tell, how it is
  checked. The one before closes with its adherence.
- `adapt_action`: one action made easier or moved, in the same method. Its dose alone changed, its
  days go on.
- `log_goal`: an action done on a day, with its amount, or not, and why, or the measure's value.

**How far you have come** (worked out from the days at each read, nothing stored)

- `progression`: a level from 1 to 10 for each open goal, endurance, strength and recovery, each on
  its own, with what the next one asks; the best week, the longest row of weeks and the longest
  session of each goal, the heaviest load of each lift; six feats, the day each was earned or how
  far it is.
- `seasons`: the season under way, where it stands, its races and its milestones (won, to come,
  missed) and what was done of what each asks before it; once a season is over, what it held, what
  changed on the way and its records.
- `save_season` (`data/seasons.json`): a season of 4 to 16 weeks agreed with you, its dates, its
  goals in front, its races and milestones, a note, and what you keep of it once it is over.

**What you try on yourself** (`data/experiments.json`, the results worked out from the days at each
read)

- `experiments`: each trial, one change kept for some weeks and the measure it is judged by, and
  where it is: to come, under way (how many days are measured, never what they say), over (the days before
  against its own, the gap, and whether it passes the measure's threshold), or decided.
- `save_experiment`: a trial agreed with you: what changes, what it is to tell, its measure, its days
  and those before it. One at a time, and nothing of it changes afterwards.
- `decide_experiment`: what you decide of it: kept once it is over, or dropped, with a note.

**Your races** (files in `data/races/`, read on each call)

- `add_race`: a target race from its GPX (a track or a route; without altitudes, they are read
  from the elevation tiles), with its start time, aid stations and cutoffs; with its slug, its
  facts or course replaced. A course written starts the download of its map area from IGN (see
  `/races` below).
- `list_races`, `get_race`: the course cut into climbs, descents and flats (km-effort, grades), and
  the predicted times: your best run of the year carried to the race's grade-adjusted distance,
  then the passing times at each aid station and cutoff, and the gels on the timeline.
- `plan_race`: the plan agreed with Claude: a pace or HR target, food and notes per segment, carbs
  and water per hour.

**Your nutrition** (the plan in `data/nutrition/plan.json`, the supplements in
`data/nutrition/supplements.json`, read on each call)

- `nutrition_plan`, `set_nutrition_plan`: the plan agreed with Claude: the kcal of a day without a
  session in a deficit and in maintenance, carbs per hour during a long run, protein a day, the
  weekly loss aimed for and when to call it stalled, the deficits' target weight, the phases:
  deficit, maintenance, or a gain with its own kcal, weekly gain and target. Without the file, the
  plan of 2026-12-27.
- `nutrition_today`: today's, or another day's (`day`: tomorrow's long run), type (from what was
  done, else planned) and its target: that base, plus what each session burns beyond rest, the
  watch's figure once it is done, an estimate from your last ones of that sport before; the phase,
  and the weight trend: the slope of the 7-day mean over the last 28 days of the phase, and on
  track, too fast, slow, stalled or not enough weigh-ins;
  the status period that covers the day, if any. Then the day's supplements by moment and each nutrient's daily average against its EFSA upper
  limit; the peak weight (the last 14 days' lean mass at 10–13 % body fat, and the range under the
  scale's ±5 points of error) and the day's target, each with its gap and dates at the pace under way;
  the levers, ranked, each with its number and window from your data; what you ate that day, by meal,
  and over the week, from the app's own diary and Yazio's, and the mean of the protein eaten over the
  28 days before, once 7 of them are noted whole enough; and a day of meal ideas for the target (CIQUAL's kcal and
  protein, the portions scaled to within 5 %, at least the protein).
- `measurements`, `log_measurement`: the body's, in centimetres, noted by hand, one entry a day at
  most: each part against the last time it was taken. Kept in `data/measurements.json`.
- `supplements`, `set_supplements`: the supplements you take, the whole list at once: brand,
  dose and moments (breakfast, lunch, dinner, bedtime, with a run), contents per serving, daily or
  every N days, start and stop.

**Your strength training** (the programme in `data/strength/program.json`, read on each call)

- `strength_program`, `set_strength_program`: the programme agreed with Claude, sent whole: two
  sessions a week (six at most), 48 h apart when they work the same muscles, the phases tied to the races (base, the marathon build, the taper
  halving the sets, Mont-Blanc's eccentric work), each exercise's doses (sets, reps or seconds,
  tempo, load cue), its Garmin catalog key (exact, or the closest one, the real exercise named in
  the step's note), its muscles as the anatomy model's structures (checked against the model),
  its regression and a home variant, and optionally what the load is on and the first load as a
  share of the body weight. Without the file, the runner's programme of 2026-11-24.
- `strength_history`: the sessions per week against the target (what a week can hold of those
  asked), this week's sets by muscle, each exercise's progression
  (top load, Epley's estimated 1RM, volume, seconds held), the last session's sets, and the
  logbook's last sessions: the watch's sets and the ones noted in the web app (its session player,
  a free session), which win on the same day. A set done a side at a time counts once.
- `schedule_strength`: a week's sessions placed around its runs (never on a day an illness or an
  injury covers, never the day before a quality session or a long run, best right after the
  quality session, 48 h apart when they work the same muscles), the pain rule (a
  structure pinned at 3/10 or more in 14 days regresses the exercise that loads it), then pushed
  to the Garmin calendar through `create_workout`. Its dry run calls nothing on Garmin.

**The watch** (these change the real Garmin account)

- `create_workout`: runs with pace or HR targets, warm-up, cool-down, repeat groups, and
  strength circuits checked against Garmin's catalog. It can be scheduled on dates.
- `schedule_workout`.
- `move_workout`: one calendar entry to another day, named by its id, day and exact name; it is
  scheduled on the new day first, then removed from the old one.
- `unschedule_workout`: one calendar entry, named by its id, date and exact name.
- `delete_workout`: one workout, named by its id and exact name. Nothing is ever deleted by
  pattern.
- `list_workouts` and `find_exercises` help write them.
- `create_course`: a route to follow, from a GPX of `data/` (`data/gpx/…`, a race's slug): a
  private Garmin Connect course with the GPX's own altitudes (Garmin's GPX import would drop them),
  sent to each watch that takes courses like Connect's "send to device". It reads the course back:
  the altitudes kept, the device messages queued. A path outside `data/` is refused.
- `list_courses`, and `delete_course`: one course, named by its id and exact name.

At most one workout a day: with two, the watch stops offering the run. Scheduling (`create_workout`,
`schedule_workout`, `move_workout`, `schedule_strength`) reads Garmin's calendar (the calendar as
last synced only when Garmin's cannot be read) and refuses a day that already holds a workout
unless `allow_shared_days`, and a past day always. `schedule_strength` checks every session before
it pushes the first: one refused, none is sent.

Every write takes `dry_run: true`, which returns the exact requests and sends nothing. A write is
never retried, so a workout or a course is never created twice. The payloads match Garmin's workout
editor, step for step, and the course body is the one Connect's web client saves.

</details>

## 🎛️ Themes and optional parts

`/settings` picks the home page's arrangement, the theme, and turns the optional parts on, one by
one. A part that is off has no page, no link, no MCP tool, no REST route and no `guide` topic.

| Part          | Adds                                                                                                                                                                 |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `today`       | the home page's morning verdict, what to do today and the day's plan, `morning_check`, the status tools                                                              |
| `journal`     | the notes on the home page, `log_note`, `journal`, `delete_note`                                                                                                     |
| `body`        | `/body`, the 3D body map, `body_history`                                                                                                                             |
| `sleep`       | the sleep page's advice and meals, `/analyses`, `sleep_insights`, `log_meal`, `delete_meal`                                                                          |
| `caffeine`    | `/cafe`, the coffees on the day, the caffeine tools, caffeine on `/analyses`                                                                                         |
| `races`       | `/races`, the 3D maps, the race and course tools, the race on `/projections`                                                                                         |
| `nutrition`   | `/repas`, the food diary (a photo, a sentence, a bar code, Yazio), `/nutrition`, the food, nutrition, measurement and supplement tools, the weight on `/projections` |
| `strength`    | `/renfo`, the session player, the strength tools                                                                                                                     |
| `blood`       | `/bilans`, the blood tests and their tools                                                                                                                           |
| `memory`      | `/memoire`, its box and what is due on the home page, what the coach may keep about you, the memory tools                                                            |
| `goals`       | `/objectifs`, the day's actions on the home page, the goal tools                                                                                                     |
| `game`        | `/progression`: the levels, the records, the feats and the seasons, the home page's lantern, `progression`, `seasons`, `save_season`                                 |
| `experiments` | `/essais`, one change tried on yourself for some weeks, the experiment tools                                                                                         |

The home page comes in three arrangements, over the same day: a **board** (every figure at a glance),
a **dial** (24 hours as a clock, the thing to do now at its centre) and a **thread** (the coach's words,
then the day from top to bottom). In the evening and at night each has the same check-in in it; by day
it is a link away, and Back closes it.

Seven themes. Three are always dark: `refuge` (the default: a lake among the firs under every page's
head, what is planned and what is noted on beige paper), `aurora` (the polar night, wide thin
letters) and `hologram` (ice lines on black, amber light, big figures, red kept for an alarm). Four
are light or dark with the system: `classic` (warm paper, a serif that speaks, one colour a place),
`paper` (ink on paper; at night, off-white ink on a near-black page), `pastel` (candy washes,
everything round) and `track` (titles as tall as a bib's number, one fluorescent yellow). Until an
arrangement is chosen, Refuge opens on the board, the others on the dial. A theme is its tokens,
`public/themes/<theme>.css`; the drawing they share is `src/ui/styles/`.

Refuge takes the light of the hour over Paris, the same on every page at once (`src/ui/light.ts`):
golden from 45 minutes before to 45 minutes after the sun rises, and the same around its setting, the
lake's teal by day, blue at night. A page left open changes by itself.

The choice is kept in a file beside the password (`SETTINGS_PATH`). Until one is saved,
`HEALTH_THEME` and `HEALTH_FEATURES` (`all`, or a comma-separated list) set the defaults.

## 🧩 API

One list of tools (`src/api/public.ts`), two faces, behind the same auth (the web session, or a
bearer token: the password or an OAuth token).

| Face | Path                                    | For                                                                                     |
| ---- | --------------------------------------- | --------------------------------------------------------------------------------------- |
| MCP  | `/mcp`                                  | Claude and other MCP clients (streamable HTTP)                                          |
| REST | `/api`, document at `/api/openapi.json` | anything else: `GET /api/activities`, `POST /api/workouts`, `DELETE /api/workouts/{id}` |

```sh
curl https://health.example.com/api/workouts \
  --header "Authorization: Bearer $TOKEN" \
  --json '{
    "name": "Plan - tue 03/11 - Easy 40",
    "sport": "running",
    "steps": [{ "duration": "40:00", "hr": { "low": 120, "high": 150 } }],
    "schedule": ["2027-01-13"]
  }'
```

The inputs are Effect schemas, used for both validation and JSON Schema. An error the caller can
act on answers `BAD_REQUEST` with a readable message. The web pages have calls of their own at
`/rpc` (`src/api/rpcs.ts`, an `effect/rpc` group).

## 🛠️ Development

```sh
pnpm install
pnpm dev                # :3000 (needs DATABASE_PATH and DATA_DIR; secrets default to .tokens/)
pnpm test               # vitest
pnpm check              # format, spelling, shellcheck, lint, types, unused code
pnpm check:security     # the workflows, the secrets, the known vulnerabilities
pnpm build && pnpm start   # as the image runs it: the browser's bundle, then the server from source
```

Node and pnpm are the versions of `package.json`; the other tools of the checks (shellcheck, the
security scanners) are pinned in `mise.toml`: `mise install`.

| Command                                      | What                                                 |
| -------------------------------------------- | ---------------------------------------------------- |
| `pnpm garmin login \| status \| logout`      | the Garmin session, from a terminal                  |
| `pnpm garmin sync [--since YYYY-MM-DD\|all]` | one sync now; `all` fetches the whole history, paced |
| `pnpm ingest [--rebuild]`                    | ingest `data/` now, or rebuild SQLite from scratch   |
| `pnpm backfill <export.zip>`                 | import Garmin's "Export your data" zip               |

A migration is the next numbered SQL file of `src/migrations/app/` (or `auth/`, the OAuth
database's), run at startup; `src/tables.ts` describes the rows.

A one-off script provides the smallest part of `src/app.ts` it needs, then runs on Node with
`runMain` from `src/main.ts` (a failure is logged and exits 1):

```ts
import { Console, Effect } from 'effect'

import { Garmin } from './src/app.ts'
import { GarminWorkouts } from './src/garmin/workouts.ts'
import { runMain } from './src/main.ts'

GarminWorkouts.use((workouts) => workouts.library({ limit: 10 })).pipe(
  Effect.tap(Console.log),
  Effect.provide(Garmin),
  runMain
)
```

> Garmin rate-limits logins per address: from a laptop the SSO may answer 429 (or a Cloudflare
> 403). Log in from the server's web app.

---

## 📚 Reference

<details>
<summary><b>🔐 Security</b></summary>

- **The Garmin session.** Only its OAuth2 tokens are kept, in their own file
  (`GARMIN_SESSION_PATH`, 0600 in a 0700 directory). They are never stored in SQLite (which the
  MCP's SQL reads) or in `data/`, and never logged. The Garmin password is never stored.
- **The Withings session.** The same: its tokens only, in `WITHINGS_SESSION_PATH` (0600 in a
  0700 directory), each rotated refresh token saved before its access token is used. The
  developer app's secret comes from the environment, never from a file the app writes.
- **The Strava session.** The same, in `STRAVA_SESSION_PATH`. It may only upload activities
  (`activity:write`): the app reads none from Strava.
- **The Yazio session.** The same, in `YAZIO_SESSION_PATH`. The Yazio email and password go to
  Yazio once, and are never stored nor logged.
- **The Claude subscription's token** (`CLAUDE_CODE_OAUTH_TOKEN`) comes from the environment, like the
  apps' secrets, and goes to Claude Code alone: the app writes it nowhere. The program gets nothing
  else of the app's environment, no tool, and an empty home made for the run. What you send it goes
  through its input, never its arguments, and is not logged; a file it names (`@/path`) stays text,
  never opened (`CLAUDE_CODE_DISABLE_ATTACHMENTS`). Two run at once at most, the other questions wait
  their turn.
- **One password** guards the app.
  - It is chosen on `/setup` (any length) and changed on `/password`.
  - Only its scrypt hash is kept (`PASSWORD_PATH`).
  - Changing it logs out every other browser, the MCP and every OAuth grant.
  - Logging out ends every browser's session, a copied cookie included.
- **Throttling.** Wrong passwords are limited to 10 a minute per client, 60 a minute in all, and
  2 checks at a time.
- **A bar code** is read in the browser: the camera's film never leaves it. The server asks Open Food
  Facts for the product with the code alone, once you press the button, and logs neither.
- **Every answer** refuses a POST from another site (CSRF), and carries
  `frame-ancestors 'none'`, `nosniff`, HSTS and `no-store`.
- **OAuth 2.1 for MCP clients.**
  - Discovery (RFC 9728, RFC 8414) and dynamic registration (RFC 7591, throttled).
  - A consent page behind the web session, then PKCE S256.
  - Access tokens last an hour; refresh tokens last 30 days and are rotated at each use. A spent
    refresh token that comes back revokes its grant.
  - Grants live in their own SQLite file (`AUTH_DATABASE_PATH`), tokens as their
    SHA-256 only.

</details>

<details>
<summary><b>🗂️ <code>data/</code> layout</b></summary>

| Path                                       | What                                                                                    | From                    |
| ------------------------------------------ | --------------------------------------------------------------------------------------- | ----------------------- |
| `fit/YYYY/<activityId>.fit`                | the activity's original FIT file                                                        | sync, export            |
| `fit/unmatched/<file>.fit`                 | export FIT files no Garmin Connect activity matches (kept, not ingested)                | export                  |
| `connect/activities/YYYY/<id>.json`        | Garmin Connect's activity summary (name, load, training effect, gear)                   | sync                    |
| `connect/activities/YYYY/<id>.export.json` | the export's summary of the activity, used when the API's is missing                    | export                  |
| `connect/strength/YYYY/<id>.json`          | a strength session's exercise sets, as Garmin Connect has them                          | sync                    |
| `connect/daily/YYYY/<date>.json`           | one day: stats, sleep, HRV, training readiness, max metrics                             | sync                    |
| `connect/body/YYYY-MM.json`                | a month of weigh-ins and body composition                                               | sync                    |
| `withings/YYYY-MM.json`                    | a month of Withings measure groups, as getmeas returned them                            | sync                    |
| `strava/<activityId>.json`                 | an activity sent to Strava: sent, already there or refused, its Strava id (not in SQL)  | Strava sends            |
| `yazio/YYYY/<date>.json`                   | a day of the Yazio diary: its entries with their nutrients, Yazio's totals of the day   | sync                    |
| `food/YYYY/<date>.json`                    | a day of the app's own food diary: each food, its meal and what the helping holds       | `/repas`, the MCP       |
| `blood.json`                               | the blood tests, each with Claude's reading if asked (read on each request, not in SQL) | `/bilans`, the MCP      |
| `memory.json`                              | the things to remember, their dates, done or not (read on each request, not in SQL)     | `/memoire`, the MCP     |
| `profile.json`                             | what you keep about yourself, by theme, and what Claude proposes (read on each request) | `/memoire`, the MCP     |
| `goals.json`                               | the goals, their methods, ticks and values (read on each request, not in SQL)           | `/objectifs`, the MCP   |
| `screens.json`                             | the goals' own screens, what is ticked and answered in them (read on each request)      | `/objectifs`            |
| `seasons.json`                             | the seasons, and what was kept of each (read on each request, not in SQL)               | `/progression`, the MCP |
| `weather.json`                             | where the weather of a run is asked for, to 0.05°, or `null`: off (not in the backups)  | `/settings`             |
| `experiments.json`                         | the trials on yourself, what was decided of each (read on each request, not in SQL)     | `/essais`, the MCP      |
| `connect/calendar/YYYY-MM.json`            | a month of the Garmin calendar (scheduled workouts)                                     | sync                    |
| `journal/YYYY/<instant>.json`              | one note of your journal                                                                | `log_note`              |
| `caffeine/YYYY/<instant>.json`             | one drink with caffeine (time, kind, mg, note), from the MCP or the app                 | the MCP                 |
| `meals/YYYY/<instant>.json`                | one meal (time, kind, note), from the MCP or the /sleep page                            | the MCP                 |
| `status/<from>.<kind>.json`                | one status period: ill, injured, travel or holiday (read on each request, not in SQL)   | `set_status`            |
| `connect/workouts/<workoutId>.json`        | a workout's steps                                                                       | sync                    |
| `races/<slug>.gpx`, `.json`, `.plan.json`  | a race's course, its facts, its plan (read on each request, not in SQL)                 | `add_race`              |
| `nutrition/plan.json`                      | the nutrition plan (read on each request, not in SQL)                                   | the MCP                 |
| `measurements.json`                        | the body's measurements (read on each request, not in SQL)                              | `/nutrition`, the MCP   |
| `strength/program.json`                    | the strength programme (read on each request, not in SQL)                               | the MCP, the web app    |
| `strength/log/YYYY/<instant>.json`         | one session of the player, or a free one: each set's reps, kg, seconds, feel            | the web app             |
| `strength/hevy.json`                       | the sessions brought from Hevy, in the one file, taken back whole                       | the web app             |
| `strength/machines.json`                   | each machine's settings (seat, pin) and load step (not in SQL)                          | the web app             |
| `demos/<CATEGORY>/<EXERCISE>/`             | an exercise's animation from Garmin's catalog: its clips and stills, served at `/demo`  | the app                 |
| `nutrition/supplements.json`               | the supplements taken (read on each request, not in SQL)                                | the MCP                 |
| `terrain/<area>/{z}/{x}/{y}.png`           | one area's relief tiles (terrarium) and its `tiles.json`, served at `/terrain`          | the app                 |
| `ortho/<area>/{z}/{x}/{y}.jpg`             | one area's aerial photos and its `tiles.json`, served at `/ortho`                       | the app                 |
| `export/<zip>/…`                           | the export's wellness JSON files, as extracted                                          | export                  |
| `anatomy/runner.glb`, `structures.json`    | the body map's 3D model and its catalog (CC BY-SA 4.0, see its README)                  | by hand                 |
| `garmin.db`                                | SQLite, rebuilt from the above                                                          | ingest                  |

</details>

<details>
<summary><b>🧮 Schema</b></summary>

Conventions:

- Timestamps are ISO 8601 UTC text, local times `YYYY-MM-DDTHH:MM:SS`, days `YYYY-MM-DD` (the
  watch's local day).
- Units are metres, seconds and m/s.

Tables and views:

- `activities`: one row per activity.
  - Its identity and time: sport, name, start (UTC and local).
  - Its effort: distance, ascent, HR, speed, cadence, power, calories.
  - A run's stride, as the watch measures it at the wrist: ground contact time, vertical
    oscillation, vertical ratio and step length. All four follow the speed: compare at the same
    pace.
  - Garmin's analysis: training load and effect, time in each HR zone (with the zone bounds).
  - The rest: gear, start point, and a simplified polyline for maps.
- `laps`: durations, distance, HR, speed, cadence, power, stride, intensity, and the workout step
  run.
- `samples`: one row per second (lat, lon, alt, hr, speed, cadence, power, distance, and the
  stride's four measures), `WITHOUT ROWID`.
- `strength_sets`: a strength session's active sets in order: the exercise as Garmin's catalog
  keys, reps, weight, duration; Garmin Connect's (as corrected there) over the FIT file's.
- `strength_log`: the sets of the sessions noted in the web app (its session player, a free
  session), one file a session in `data/strength/log/`, and of those brought from Hevy
  (`data/strength/hevy.json`): the exercise really done, the set and side,
  reps, kg (each hand's for dumbbells), seconds, how it felt (easy, right, hard), and what was
  advised.
- `daily`: one row per day.
  - Recovery: sleep (times, stages, score), overnight HRV and its status, resting HR, body
    battery.
  - Activity: steps, stress, intensity minutes.
  - Garmin's verdicts: training readiness, recovery time left (hours), VO2max, race predictions.
- `body`: weigh-ins with body composition, Garmin's and Withings' (`source = 'WITHINGS'`, which
  wins a weigh-in both have).
- `planned_workouts`: the Garmin calendar, with each entry's id, its workout's id and its steps.
- `journal`: your notes (`log_note`), one file each in `data/journal/`; `body` (JSON) for a pain
  pinned on the body map. A deleted file's row goes at the next ingest (`delete_note` runs one).
- `caffeine`: what you drank (`log_caffeine`), one file each in `data/caffeine/`: time (its key),
  day (Paris), kind, mg, note.
- `meals`: when you ate (`log_meal`), one file each in `data/meals/`: time (its key), day (Paris),
  kind, note.
- `food`: what you ate, from the app's own diary (`data/food/`) and Yazio's (`data/yazio/`), one file
  a day each: day, time logged, meal, name, amount and unit, and what the amount holds (kcal, carbs,
  protein, fat; a food typed by hand may have its kcal alone). A day without rows is a day not logged.
- `raw_files`, `sync_runs`: what was ingested, and each sync with Garmin Connect.
- Views: `activity_summary` (paces, minutes, zones in minutes), `weekly` (per ISO week and sport).

</details>

<details>
<summary><b>🧱 Modules</b></summary>

```
src/
  garmin/
    sso.ts              Garmin's SSO: login (mobile, then portal), MFA, ticket → tokens, refresh
    session.ts          the session's tokens (0600), refreshed under a lock
    api.ts              Garmin Connect's API; writes never retried
    sync.ts             Garmin Connect → data/ → ingest, the hourly loop
    login.ts            the login's two steps, for the web and the CLI
    workout-builder.ts  workout inputs (paces, HR, durations, exercises) → Garmin's JSON
    workouts.ts         create / schedule / move / unschedule / delete, then refresh the calendar
    cli.ts              pnpm garmin login | status | logout | sync
  strava/               the watch's activities → Strava: what is sent and what Strava says of it
                        (upload.ts, without I/O), its API (client.ts), the session's tokens
                        (session.ts), the loop every 10 minutes (sync.ts)
  api/                  the public API, one list of tools (tool.ts, public.ts, with the server's
                        instructions; the long texts in guide.ts) served as MCP (mcp.ts, /mcp)
                        and REST with its OpenAPI (rest.ts, /api); the pages' own
                        calls: their contract (rpcs.ts), their views (views.ts), /rpc (rpc.ts)
  server/               the HTTP server (effect/http's router): main.ts (Node, the jobs), dev.ts
                        (under Vite), routes.ts (every route), gate.ts (the password in front of
                        everything, the headers), session.ts (login, logout, the password),
                        oauth.ts, withings.ts, strava.ts, upload.ts (a race's GPX), files.ts
                        (animations, anatomy, map tiles), pages.ts (the pages, rendered),
                        assets.ts (the client's bundle)
  ui/                   the pages, Effect UI: app.ts (the shell), routes.ts (the routes and the
                        optional part each belongs to), pages/ (one component a page), queries/
                        (what a page reads), charts/ (plain SVG), map/ (the race's 3D map,
                        MapLibre), body/ (the body map's 3D scene), strength/ (the session
                        player, the 3D moves), client.ts (the browser's entry)
  oauth/                the MCP's OAuth server: schema, service, consent page, metadata
  races/                the races: gpx.ts, course.ts (profile, segments), pacing.ts, race.ts (the
                        files and get_race's view), terrarium.ts (elevation tiles), area.ts (a
                        map area's box, zooms and IGN tiles), all without I/O; races.ts, terrain.ts
                        (data/races, data/terrain, data/ortho, AWS tiles) and areas.ts (the
                        areas downloaded from IGN)
  app.ts                the app's layers, composed once: Storage, Garmin, Withings, Strava, Yazio,
                        Services, App
  main.ts               the Node platform and runMain, for the CLIs and one-off scripts
  tables.ts, db.ts      the tables' rows and the SQLite connection (effect/sql), migrated at
                        startup from migrations/ (app/, auth/: numbered SQL files)
  features.ts           the themes and the optional parts; settings.ts, their file and /settings
  fit.ts, connect.ts    FIT files and Garmin Connect's JSON → rows
  ingest.ts, export.ts  data/ → SQLite; the GDPR export zip → data/
  reader.ts             the MCP's read-only SQL, in a child process killed past 30 s
  tools.ts, stats.ts    the MCP's and the web pages' queries
  vision/               the projections: a trend carried to race day (trend.ts), the training load
                        day by day (load.ts), both without I/O; the /projections page's view
                        (projections.ts)
  auth.ts               the password and the web sessions
  format.ts             the pages' formats (paces, durations, dates), in French
  journal/              the journal: a note and its pinned pain (note.ts), the writer and its
                        deletes (log.ts), the body history (history.ts)
  morning/              the morning: its parts put together (morning.ts), the decision rule
                        (decision.ts), the status periods (status.ts), all without I/O;
                        statuses.ts (their files)
  day/                  the day of the home page: its moments (moments.ts), the week around it
                        (week.ts), the coach's words (brief.ts), put together (view.ts), all
                        without I/O
  weather/              the weather of a run: a place to 0.05° (place.ts), the three hours ahead in
                        words (line.ts), both without I/O; weather.ts (Open-Meteo, the place's file)
  coach/                the week as a coach reads it (week.ts, without I/O), its queries and its move
  say/                  « Dis-moi »: what Claude is told and may answer, what it understood turned
                        into cards, then into the journal, the meals, the memory, the goals
  caffeine/             an intake and the drink catalog (intake.ts), the decay, cut-off and views
                        (kinetics.ts), caffeine against the nights (sleep.ts), all without I/O;
                        caffeine.ts (the writer, the views)
  meals/                a meal and its kinds (meal.ts, without I/O); meals.ts (the writer)
  json-files.ts         one JSON file of data/ changed under a lock and replaced whole, never written
                        over when it does not read
  assistant/            a question to Claude, on the owner's subscription: the files it carries
                        (attachment.ts), what Claude Code is given and what it prints
                        (claude-code.ts), both without I/O; the program's run (assistant.ts)
  food/                 the app's own food diary: a helping and its day (food.ts), a form's portion
                        (portion.ts), a bar code and its product (code.ts, product.ts), the
                        question to Claude (reading.ts), all without I/O; diary.ts (the writer),
                        products.ts (Open Food Facts)
  blood/                the markers, their units, normal variation and alert limits (markers.ts), a
                        test read by rules (analysis.ts), the two questions to Claude (reading.ts),
                        all without I/O; blood.ts (the file, the context from the app's data)
  memory/               a French date in a sentence (due.ts), a thing and its lists (thing.ts), both
                        without I/O; memory.ts (the file)
  profile/              what the owner keeps about themselves (fact.ts), how a question to Claude
                        carries it (about.ts), both without I/O; profile.ts (the file)
  goals/                a goal and its methods (goal.ts), the adherence and the verdict
                        (adherence.ts), what to try when an action slips (levers.ts), its seven
                        days (challenges.ts), where the pace leads (pace.ts), the one thing to say
                        (nudge.ts), the views and the questions to Claude (plans.ts), the times it
                        was practised (practice.ts), all without I/O; what the data say of a day
                        (facts.ts), goals.ts (the file); a goal's own screen (screen.ts) and
                        what it counts (numbers.ts), screens.ts (its file)
  game/                 a level a domain (ranks.ts), the records (records.ts), the feats
                        (achievements.ts), a season (season.ts), its races and milestones (bosses.ts)
                        and its review (season-report.ts), all without I/O; the /progression page's
                        view (game.ts), seasons.ts (the file)
  experiments/          a trial and its form (experiment.ts), what its measure says of some days
                        (reading.ts), where it is and its result (state.ts), what it would move in a
                        goal (linked.ts), the question to Claude (ideas.ts), all without I/O;
                        experiments.ts (the file, the page's view)
  yazio/                Yazio's food diary: Yazio's answers and the day files (diary.ts, without I/O),
                        its API (client.ts), the session's tokens (session.ts), the loop (sync.ts)
  nutrition/            the nutrition plan (plan.ts), the day's type (day-type.ts), the weight
                        trend (trend.ts), the supplements (supplements.ts), the peak weight
                        (peak.ts) and its levers (levers.ts), the meal ideas (ideas.ts), what was
                        eaten (eaten.ts), a sheet of measurements (measure.ts), all without I/O;
                        nutrition.ts (the files, the view), measurements.ts (the file)
  strength/             the strength programme (program.ts), the week's placement (schedule.ts),
                        the sets from Connect and FIT (sets.ts), the history (history.ts), the
                        pain rule (pain.ts), a session as a workout (workout.ts), the next loads
                        (loads.ts), the home sessions with a chair (home.ts), a session as the
                        player's steps (steps.ts), the logbook's files and rows (log.ts), every
                        movement once and what can stand in for it (catalogue.ts), the muscle
                        groups (muscles.ts), a Hevy export read and its names tied (hevy.ts), the
                        exercises' demonstrations (demos.ts, animated.ts, studio-types.ts,
                        studio-moves.ts), all without I/O; strength.ts (the programme's file, the
                        week, the page's view, the player's session), logbook.ts (the logbook's and
                        machines' files), import-hevy.ts (an export looked at, then added),
                        demo-media.ts (the animations fetched from Garmin and kept)
  anatomy/              the body map's model: its catalog, search and checks (catalog.ts), the
                        files in DATA_DIR/anatomy served read-only (anatomy.ts)
```

</details>

<details>
<summary><b>🌐 Web pages</b></summary>

Five places, each with its pages: the day (`/`, `/memoire`), the sport (`/semaine`, `/activities`,
`/runs`, `/renfo`), the meals (`/repas`, `/nutrition`, `/cafe`), the health (`/sleep`, `/body`,
`/bilans`, `/analyses`) and what is ahead (`/objectifs`, `/progression`, `/essais`, `/races`,
`/projections`). A bar at the bottom of a phone, a rail on a tablet, a sidebar on a desk. A page
opens on one sentence and the figure that matters; what explains it is drawn below, the rest
folded.

- `/`: the day, arranged as the settings say: on a 24-hour dial, as a thread of moments or as a
  board.
  - The coach's words, one to three sentences: how the night was, against its 28-day normal, the
    morning's decision as `morning_check` gives it (do the plan, a lighter version, an easy 30'
    instead, or rest and the day to move it to), what is left to do; from noon it starts with what
    is now, in the evening it ends with tomorrow. One button, for now.
  - After a session run with a pain, how that pain is now, from 0 to 10, in one tap (with the
    `body` part).
  - The day's moments, each at its hour: the night, the planned workout or the strength session, the
    meals, the coffees and the last one advised, what is to be remembered and the goals' actions,
    ticked from here or noted with their dose, the bedtime; from the evening on, the night to come.
  - What is left to eat, the night, the week's hours, the next race and the open goals, each to its
    page.
  - The weather of the three hours ahead, for a run or a walk still to do outside (once turned on).
  - The status period, ended by « C'est fini »; the journal when it has notes; when the watch was
    last read, and the tap that reads it again.
- « Dis-moi », on every page (the `/` key opens it): a sentence, a photo or a question. Claude sorts
  it (a meal, a coffee, a pain, a thing to remember, a day ill or away, a goal's day or its result, a
  note) or answers from your data; what it understood is shown as cards to correct, nothing is kept
  before « Garder », and one tap takes it back. Without Claude, the same words go to the journal, the
  memory or a coffee by hand.
- `/semaine`: a week as a coach reads it: one sentence, its seven days (done, planned, missed,
  added), its hours against the usual ones, and one change for the next week, moved on Garmin's
  calendar after a yes.
- `/repas`: the food diary, a day at a time.
  - What is left of the day's target (the plan's base, plus what the sessions done or planned burn),
    the protein, the carbs and the fat, and the carbs per hour during a run.
  - A photo, a sentence, a usual food or figures typed by hand: each food is shown with its grams and
    its values, corrected, then added to a meal. A weight guessed by eye says so.
  - A pack's bar code, filmed or typed: its values for 100 g from
    [Open Food Facts](https://world.openfoodfacts.org)
    ([ODbL](https://opendatacommons.org/licenses/odbl/1-0/)), one the pack does not give left for you
    to copy from its label, then the amount eaten.
  - The day by meal, the app's own foods corrected (the amount, the values for 100 g) or deleted, a
    past day's meal copied into today's, and the last 7 days, a day not logged as a dash.
  - Today's supplements by moment, the every-N-days ones with their next dose, and each
    nutrient's daily average against its upper limit (over it said in words).
  - Ideas for today: a breakfast, a lunch in a box, a snack and a dinner (no oven),
    each meal's kcal and protein, the day's total against the target.
- `/bilans`: the blood tests, one day at a time: what to look at first, then what is within the lab's
  range and what has none; each value on its range, its change since the last test and whether it is
  more than the marker's normal variation, what can distort it with its source; Claude's reading when
  asked; a report to import, checked line by line before it is saved.
- `/memoire`: the box, a search, then what is late, due today, to come, undated and done.
- `/memoire/profil`: what the coach may count on about you, by theme, added, changed or erased by hand;
  what Claude proposes waits there, one at a time, until you keep it.
- `/objectifs`: each goal with its method.
  - An action's dose of the day, noted whole, short, by its amount or by a guided session (its clock,
    its pause, its minutes noted once); else its box, or what the watch read.
  - Its last seven days and its last finished week, each day to put right, how much was done of what
    was asked, the weeks held in a row, a step up or down when its days allow it.
  - The measure, how the method held over 28 days and what to do about it: keep it, adapt one
    action, or change it for one of three proposed or one written by hand; what was already tried.
  - Or a screen of its own over that card, for a goal that is not sport: eight blocks at most, in
    the order you put them (the next session, figures, weeks, milestones, lines to tick, a question,
    a note). Claude can propose one, looked at before it is applied.
- `/runs`: running over 26 or 52 weeks, or all of it.
  - Volume: km per week and the time per HR zone.
  - Each run's pace, and the longest run.
  - VO2max and race predictions.
- `/activities`, `/activities/$id`: every activity of a period, by week and by sport, with what
  each sport takes of its hours, then one in full.
  - Its numbers and its route: flat (drawn from its polyline, no map tiles), or in 3D on its
    relief as a race's course, from this server's tiles only. Inside an area already there (a
    race's, an earlier run's), 3D at once; elsewhere « Voir en 3D » has the server download the
    area's IGN relief and photos first (IGN then receives a rectangle around the run, from the
    server), one click per place.
  - Its pace, HR and altitude on one crosshair.
  - Its kilometres and laps.
- `/sleep`: over 30, 90 or 365 nights, or all of them.
  - The last night.
  - The period against the one before.
  - Advice, from 90 nights at least: the window to aim for, tonight's target and the week's debt;
    the analysis behind it is on `/analyses`.
  - Tonight's dinner and tomorrow's daylight: dinner before, breakfast from, the light's window;
    « J'ai dîné » and a meal at another time, today's meals (each deletable).
  - The stages and the schedule night by night.
  - HRV against its baseline, and body battery.
- `/progression`: the season under way, a point a week along its trail, beside its next race or
  milestone and how much of what prepares it is done; the seasons to come and those that are over.
  Then how far each domain has come, in three views: a ring and a level a domain, opened on what
  the next one asks and on its measures; the records of the goals and of the lifts; the feats
  earned, and those on their way.
- `/progression/saison`: a season's name, its dates, the goals it puts in front, its races and
  milestones, and the way to delete it.
- `/progression/bilan`: a season that is over: what was held of each goal in front, before and after
  a change of method, what came of its races and milestones, its records, and what you keep of it in
  your own words. Claude drafts them on a button that says what leaves, and nothing is kept unread.
- `/essais`: one change tried on yourself, judged by one of your measures (sleep, HRV, resting heart
  rate, steps, weight, a goal).
  - What changes, what it is to tell, its days and those it is compared to: all of it chosen before
    the first day, by hand or from three ideas asked of Claude.
  - Under way, the days measured and nothing else; once over, the days before against its own, the gap
    beside the measure's threshold and how many days each side holds, the days ill left out.
  - Kept or dropped by you, with a note. Kept, the action of its goal can take the moment tried, after
    a yes. The trials decided stay on the page.
- `/races`, `/races/$slug`: the races you prepare, a GPX upload, then one race:
  - Its course in 3D on its relief (MapLibre, no basemap vendor), colored by grade, with a flight
    along it; on IGN's aerial photos (Satellite, the default) or the relief tinted by altitude.
  - Its map area: when a course is written (the upload, `add_race`), the server downloads IGN's
    relief (RGE ALTI, 1 to 5 m) and aerial photos (BD ORTHO) around it, from the open
    Géoplateforme (Licence Ouverte 2.0, no key), into `data/terrain/` and `data/ortho/`: 2 to 5 km
    past the course each side, z8 to z15 for the relief and z16 for the photos, a zoom less for a
    big ultra (1 500 and 5 000 tiles at most). Past the border, AWS Terrain Tiles fill the relief
    and the photos stop. Until it is there the map stands on AWS's 30 m relief, and the page
    shows the download's progress (or offers it again).
  - Its profile, one cursor with the map.
  - The plan per segment, the passing times, the cutoffs' margins and the gels.
- `/projections`: where the last 12 weeks lead if nothing changes, to the next race (a trend, not a
  forecast).
  - Garmin's predicted time for the race's distance (a road race only; the marathon's, carried
    nowhere, without the `races` part) and the weight (with the `nutrition` part), each week's
    median, then the Theil–Sen slope carried from the last week to race day with its 80 % band; the
    time the race's own course asks is said beside it.
  - The training load: acute (7 days) over chronic (28 days, a week's worth), against the 0.8–1.3
    zone, carried over the sessions planned on Garmin (their duration times the sport's recent load
    per minute). Garmin's own chronic load is not used: its feed repeats one value for weeks.
- `/analyses`: what the data say together, over 90 nights, a year or all of them; associations,
  never causes. The score by bedtime (a chart and its table) and by duration, the regularity, the
  nights by the training load of the day before, by the gap from dinner to sleep, against the
  caffeine left at bedtime once there are 10 a side (with the `caffeine` part), and the nights your
  journal tags.
- `/body`: the body map, a 3D anatomical model of the whole body (three.js) to click where it
  hurts.
  - Hover names a structure in French, a click pins a pain at that point: intensity, kind, when,
    since when, a note. It goes to the journal.
  - Layers peel off (fascias, muscles, tendons, ligaments, bones) and a side can be hidden, to
    reach the deep structures; a search and a list do the same without the 3D view.
  - The pains of the last 7, 30 or 90 days glow on their structures, by intensity.
  - The model (`data/anatomy/`, outside git) is served by `/anatomy/runner.glb` and
    `/anatomy/structures.json`; without it the page says so. Its credits (CC BY-SA) are on the
    page. `scripts/anatomy/` builds it from Z-Anatomy (Blender, glTF Transform; see its README).
  - A pain is placed by its region for the morning's decision: a lower limb's can stop or cap a
    run, a back, neck or trunk one can cap it, a head or arm one changes none. Any of them
    lightens the strength exercises that load its region.
- `/renfo`: strength training, at the gym or at home.
  - The next session, to follow here or on the watch; this week's and next week's sessions placed
    around the runs, the days set aside and why.
  - Each programme session at the gym or at home, and where it is best done: the programme's word
    (session A at the gym, for its loads; B anywhere), else from its exercises (a third or more
    losing their load at home: the gym). At home, a chair and nothing else: each exercise's home
    variant has its own dose and cue when the body weight needs more reps or a slower tempo.
  - `/renfo/seance`, the session player, as a coach app runs a session: a warm-up, then set after
    set the target (reps or a timed hold, tempo) and the load to put on, the reps and kg typed with
    − and +, how it felt (easy, right, hard), the rest counted down with three beeps and the next
    set under it; per side, left then right. The load moves set by set with the last one, the
    screen stays on, a reload resumes the session; the end goes to the logbook, with a note.
  - A machine taken, or at home any exercise: another of the same muscles, done with what is there,
    stands in for the sets left of that session, at its own load; first the ones done before, never
    one that loads what hurts. The programme does not change.
  - `/renfo/programme`: how many sessions a week, one to six, the rest of the programme as it is.
    Two sessions keep their 48 h when they work the same muscles first; what a week cannot hold is
    said.
  - `/renfo/muscles`: the week's sets by muscle, one for a muscle an exercise works first, a half for
    one it works too, easy sets left out.
  - `/renfo/libre`, a free session: an exercise after another, from the programme's and the
    library's, each with its sets, reps or seconds and load, filled from its last time; kept in the
    browser until it ends, then in the logbook.
  - `/renfo/carnet`, the logbook: its last sessions, each of which can go, and the ones brought from
    Hevy, taken back together.
  - `/renfo/hevy`, what you lifted in [Hevy](https://www.hevyapp.com): its CSV export (in Hevy:
    Profil, Réglages, Exporter et importer, Exporter les séances), ten megabytes at most, read by
    your server alone. First a look at what it holds, nothing written: the sessions to add, the days
    the logbook already has (left as they are), the names it does not know, each to tie to an
    exercise or to keep. Then the whole of it at once, or nothing. A row is a set, a dumbbell's
    weight one hand's; warm-ups and cardio stay out.
  - Each exercise shown done in 3D: Garmin Connect's animation whenever Garmin has the movement (a
    3D model, five angles to choose from, looping without sound), a close variant with a note under
    it of what to do differently (dumbbells for the bar, the chair, one leg, the knee bent); else,
    for the 17 movements Garmin's catalog does not have, the app's studio mannequin in Garmin's
    manner (a smooth pewter body, an orange t-shirt, black shorts, running shoes with white soles,
    on white with a soft shadow) doing the exercise's own movement with the chair, wall, step,
    bench, mat or cable around it, at the exercise's tempo: each move a pose computed at any instant
    of its loop (`strength/studio-moves.ts`), the body MakeHuman's rigged human (CC0 mesh, MIT rig,
    via OpenGym3D; `public/models/garmin-mannequin.glb`, built by `scripts/build-mannequin.py` with
    Garmin's featureless head and running shoes), its bones turned each frame: the spine and the
    neck curved over their bones, each limb solved toward its ankle or wrist, an elbow pinned where
    a plank puts it, the foot set from its shin and never turned back (three.js, one renderer for
    the page, `ui/strength/move-3d-engine.ts`). It loops with a pause, half speed, five camera
    presets and a drag to turn round it. The server fetches an animation from Garmin's public
    catalog the first time it is shown and keeps it in `data/demos/` (left out of the backups): the
    browser asks nobody else. The next exercise plays small during the rest.
  - `/renfo/exercices`: every exercise the sessions use, warm-ups and stretches included, each
    with its demonstration (tapped to play) and how to do it. When the demonstration is a variant
    or the mannequin, a link to the exercise's own video on MoveKit's site.
  - `/renfo/bibliotheque`: 697 exercises in French, by muscle, equipment (or what a chair at home is
    enough for) and name: how to do it, the muscles, the level. The data are
    [MoveKit](https://movekit.com)'s open exercise database,
    [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (`strength/movekit.json`, a selection
    of its fields, rewritten by `scripts/movekit.mjs <release tag>`). Its videos are not under that
    licence: the app embeds and keeps none, and links to the page that plays each. 80 exercises are
    shown in the app too, by the same movement's Garmin animation or mannequin. The same data name
    what stands in for an exercise in the player, what a free session notes and what Hevy's names are
    tied to.
  - The next load of each exercise, by double progression: every set at the reps without a hard
    one, one step up (a bar's 2.5 kg, a dumbbell's 2, a machine's 5 or its own step); a set two
    reps short, one step down; else the same. New reps are carried by the estimated 1RM and the
    cue's reps in reserve; a first time, or one after 90 days, starts from the cue's kg, else a share
    of the body weight, else a test set. The pain rule holds a step up. Each machine keeps its settings (seat, pin).
  - At home, with nothing but a chair: legs (the tendon-friendly session A, a wall sit for the
    knee), hips and core, a 20-minute circuit, upper body, and a quarter of an hour of mobility,
    each guided the same way and logged.
  - The 3/10 rule: the exercises that load a structure pinned at 3/10 or more in 14 days, and
    their regressions.
  - What the week works on the 3D model (primary and secondary muscles), the pains over it.
  - Sessions per week against 2, each exercise's progression, the last session and the logbook
    (each session deletable); without any, how to start.
  - The programme's sessions with the phase's doses, tempo, load, next load and muscles.
- `/nutrition`: the weight, over 90 days or a year.
  - The weight trend against the plan (on track, too fast, slow, stalled, not enough weigh-ins),
    and the phase with its end; in a gain, its interval, which can be changed there.
  - Each weigh-in, its 7-day mean and the corridor of the deficit or of the gain.
  - The last weigh-in; the protein eaten a day over 28 days; the body's measurements, a sheet a day,
    each part against the last time it was taken.
  - The peak weight: a range from the lean mass, with the scale's error, the gap and the dates at
    the pace under way, the day's target as the near step (a gain's own until a deficit begins), the
    10 % floor; and the ranked levers.
  - Fat and muscle mass.
- `/cafe`: caffeine: today's card and its curve to bedtime, 30 days of mg and of last coffees
  against the cut-off; the nights compared once there are 10 a side are on `/analyses` (here while
  the `sleep` part is off).
- `/garmin`: the connection, the login, sync now, the whole history, and the last syncs; the
  Withings and Strava connections, and Yazio's with the `nutrition` part.
- `/access`: the apps allowed on the MCP, each revocable.
- `/settings`: the home page's arrangement, the theme, the optional parts turned on or off, and the
  weather of a run.
- `/setup`, `/login`, `/password`: the app's password.

</details>
