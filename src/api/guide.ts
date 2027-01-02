import { Array as Arr, Record as Rec } from 'effect'

import { BIODATABASE, EUBIVAS, G158, MARKER_KEYS, MARKERS } from '../blood/markers.ts'
import { CATALOGUE } from '../blood/reading.ts'
import { DRINK_KINDS, DRINKS } from '../caffeine/intake.ts'
import {
  BEDTIME_LEFT_MG,
  DAY_LIMIT_MG,
  DEFAULT_BEDTIME_MIN,
  DOSE_LIMIT_MG,
  HALF_LIFE_H,
  RULE_HOURS,
  SHORT_NIGHT_H,
  SHORT_NIGHT_INTAKES,
  SHORT_SLEEP_EXTRA_KCAL,
  STANDARD_COFFEE_MG,
} from '../caffeine/kinetics.ts'
import { HIGH_MG, MIN_NIGHTS } from '../caffeine/sleep.ts'
import { LEAST } from '../experiments/experiment.ts'
import type { Metric } from '../experiments/experiment.ts'
import { GAUGES } from '../experiments/reading.ts'
import type { Feature } from '../features.ts'
import { clock } from '../format.ts'
import {
  ENDURANCE_STEPS,
  MILESTONE_STEPS,
  NIGHT_DAYS,
  NIGHT_STEPS,
  PRACTICE_STEPS,
  RANK_DAYS,
  RANK_WEEKS,
  STRENGTH_STEPS,
  TIMES_STEPS,
} from '../game/ranks.ts'
import type { Steps } from '../game/ranks.ts'
import {
  EASY_SWAP_MIN,
  MOVE_WITHIN_DAYS,
  PAIN_CAP,
  PAIN_DAYS,
  PAIN_STOP,
} from '../morning/decision.ts'
import { KCAL_TOLERANCE, SCALE } from '../nutrition/ideas.ts'
import { CAUTIONS, UPPER_LIMITS } from '../nutrition/supplements.ts'
import { MAX_ROWS } from '../reader.ts'

// The MCP's long reference texts, sent once on demand by the guide tool rather than in every
// tool's description (each description stays short: when to use it, its inputs, its answer's top
// keys). A topic is a domain's model, then what each of its tools does in full. Like the tools, a
// text follows the optional parts of the app (see features.ts): a piece of an optional part is
// there only while that part is on, and a topic left without a piece is neither listed nor
// answered.

export const SYNC_NOW_TIMEOUT_S = 120
export const SYNC_NOW_MAX_S = 300

// A piece of a topic's text: for every install, or while one of the parts `on` is on
interface Piece {
  readonly text: string
  readonly on?: ReadonlyArray<Feature>
}

const always = (text: string): Piece => ({ text })
const within = (on: ReadonlyArray<Feature>, text: string): Piece => ({ text, on })

const shown = (on: ReadonlyArray<Feature>) => (piece: Piece) =>
  piece.on === undefined || Arr.some(piece.on, (part) => on.includes(part))

// What each write does, the data model's first line: one clause a part
const WRITES: ReadonlyArray<Piece> = [
  always(
    'the workout tools (create_workout, schedule_workout, move_workout, unschedule_workout, delete_workout) write to the Garmin calendar and refresh planned_workouts right after'
  ),
  within(
    ['races'],
    'create_course puts a private course (a route to follow) from a GPX of data/ on Garmin Connect and sends it to the watch, delete_course removes one'
  ),
  within(
    ['journal'],
    "log_note adds a note to the user's journal and delete_note removes one logged by mistake"
  ),
  within(
    ['memory'],
    'remember keeps what the user must not forget, change_memory changes a thing (its words, its date, done) and delete_memory forgets one; save_profile_fact proposes a lasting fact about the user, that waits until they keep it, and delete_profile_fact erases one'
  ),
  within(
    ['today'],
    'set_status records a status period (ill, injured, travel, holiday) and delete_status removes one'
  ),
  within(
    ['caffeine'],
    'log_caffeine logs a drink with caffeine and delete_caffeine removes one logged by mistake'
  ),
  within(
    ['sleep'],
    'log_meal logs when the user ate and delete_meal removes a meal logged by mistake'
  ),
  within(['body'], "body_history reads the pains pinned on the web app's 3D body map"),
  within(
    ['blood'],
    'log_blood_test saves a blood test the user checked and delete_blood_test removes one'
  ),
  within(['races'], "add_race and plan_race write the user's target races and their plans"),
  within(
    ['goals'],
    "save_goal, save_milestone, start_method, adapt_action and log_goal write the user's goals, their milestones, methods, ticks and values"
  ),
  within(['game'], "save_season writes the user's seasons, what is kept of each included"),
  within(
    ['experiments'],
    'save_experiment saves an experiment agreed with the user and decide_experiment writes what they decided of it'
  ),
  within(['nutrition'], 'set_nutrition_plan writes the nutrition plan agreed with the user'),
  within(['nutrition'], 'set_supplements writes the supplements the user takes'),
  within(['nutrition'], "log_measurement notes the body's measurements of a day, in cm"),
  within(
    ['nutrition'],
    "log_food logs foods eaten into the app's food diary and delete_food removes one logged by mistake"
  ),
  within(
    ['strength'],
    "set_strength_program writes the strength programme, schedule_strength places a week's strength sessions and pushes them to the Garmin calendar"
  ),
  within(
    ['sleep'],
    "sleep_insights analyses the nights (bedtime and duration against recovery, the window they point to, tonight's advice)"
  ),
]

const writesOn = (on: ReadonlyArray<Feature>) =>
  Arr.join(
    Arr.map(Arr.filter(WRITES, shown(on)), (piece) => piece.text),
    '; '
  )

// The data model, its first line apart (it depends on the parts on)
const DATA_MODEL: ReadonlyArray<Piece> = [
  always(`
Conventions: timestamps ISO 8601 UTC text, start_local local wall time, day YYYY-MM-DD (local). Metres, seconds, m/s, bpm, kg. Cadence is steps/min on foot, rpm on a bike.
A run's stride (Garmin's running dynamics, measured by the watch at the wrist; NULL off a run, and on its seconds walked or stopped): ground_contact_ms (milliseconds a foot stays on the ground), vertical_oscillation_cm (the bounce of each step), vertical_ratio_pct (the bounce over the step's length, in %: lower wastes less) and step_length_m (one step, left to right; cadence × step_length_m = metres per minute). All four follow the speed: faster means a shorter contact and a longer step, so compare two runs, or the start and the end of one, at the same pace only. A wrist estimate: read the trend over several runs, not a single value.
Tables and views:
- activities: one row per Garmin Connect activity (id = its activity id). sport (Connect's type: running, trail_running, cycling, lap_swimming, hiking, strength_training…), name, start_time, start_local, day, elapsed_s, moving_s, distance_m, ascent_m, descent_m, avg_hr, max_hr, avg_speed, max_speed, avg_cadence, max_cadence, avg_power, max_power, norm_power, avg_ground_contact_ms, avg_vertical_oscillation_cm, avg_vertical_ratio_pct, avg_step_length_m (the stride), calories, training_load (Garmin's EPOC load), aerobic_te / anaerobic_te (training effect 0-5), te_label (TEMPO, BASE…), vo2max, rpe (0-10) and feel (0-100) entered after it, hr_z1_s…hr_z5_s (seconds in the watch's HR zones), hr_zone_bounds (JSON: the zones' top bounds [z0, z1…z5]), workout_name (the structured workout run, as in planned_workouts.name), gear, device, start_lat/start_lon, polyline (Google encoded, precision 5).
- activity_summary (view): the same in Connect's units: distance_km, moving_min, pace_min_km (m:ss, on foot), speed_kmh, cadence, the stride without its avg_ (ground_contact_ms, vertical_oscillation_cm, vertical_ratio_pct, step_length_m), z1_min…z5_min. Use it to list activities.
- laps: activity_id, idx (0-based), start_time, elapsed_s, moving_s, distance_m, avg_hr, max_hr, avg_speed, max_speed, avg_cadence, avg_power, avg_ground_contact_ms, avg_vertical_oscillation_cm, avg_vertical_ratio_pct, avg_step_length_m, ascent_m, descent_m, intensity (active, rest, warmup, cooldown), trigger (manual, distance…), workout_step.
- samples: per second: activity_id, t (seconds from start), lat, lon, alt, hr, speed, cadence, power, distance (cumulative m), ground_contact_ms, vertical_oscillation_cm, vertical_ratio_pct, step_length_m. Large: always filter by activity_id.
- daily: one row per day. Sleep is the night ending that morning: sleep_start, sleep_end, sleep_s, deep_s, light_s, rem_s, awake_s, nap_s, sleep_score; hrv (overnight average, ms), hrv_weekly, hrv_status (BALANCED, UNBALANCED, LOW…), hrv_baseline_low/high; resting_hr, min_hr, max_hr; body_battery_high/low/wake/charged/drained; steps, distance_m, active_kcal, total_kcal; stress_avg, stress_max; intensity_moderate_min, intensity_vigorous_min; respiration_avg, spo2_avg; readiness (the morning's training readiness 0-100), readiness_level, readiness_feedback, recovery_time_h (Garmin's recovery time left, hours), acute_load (Garmin's 7-day acute load); chronic_load (Garmin's training-status feed can repeat one value for weeks: weekly_load computes acute and chronic from the activities), training_status; vo2max / vo2max_cycling (only on days measured); race_5k_s, race_10k_s, race_half_s, race_marathon_s (Garmin's predictions).
- weekly (view): per ISO week (week = Monday) and sport: activities, distance_km, moving_h, ascent_m, training_load, longest_km, z4_z5_min.
- body: weigh-ins: time, day, weight_kg, bmi, body_fat_pct, body_water_pct, muscle_mass_kg, bone_mass_kg, visceral_fat, source ('WITHINGS' for the Withings scale, synced on its own every hour; else Garmin's source type, e.g. INDEX_SCALE, MANUAL).
- planned_workouts: the Garmin calendar's scheduled workouts: id (the calendar entry: unschedule_workout's schedule_id), day, workout_id (the library's workout: schedule_workout, delete_workout), name, sport, description, estimated_duration_s, estimated_distance_m, steps (one readable line per step: "interval 3:00 HR 165-172", "5× [...]").`),
  within(['journal', 'body'], `\n- journal: the user's notes`),
  within(['journal'], ' (log_note; journal lists them, delete_note removes a mistake)'),
  within(
    ['journal', 'body'],
    ": time (the instant written, its key), day (the day it is about), text, body (JSON, NULL unless the note is a pain pinned on the body map: structure (the anatomy model's id, e.g. vastus_lateralis_r), side, point [x, y, z] (metres on the model, Y up, origin between the feet, right side at -x), pain 0-10, kind, when (array), since; read it with json_extract(body, '$.pain')"
  ),
  within(['body'], ', body_history names the structures'),
  within(['journal', 'body'], '); one file each in data/journal/.'),
  within(
    ['memory'],
    '\n- the memory is not in SQL: memories (file data/memory.json), and profile, what the user keeps about themselves (file data/profile.json).'
  ),
  within(
    ['blood'],
    '\n- the blood tests are not in SQL: blood_tests (file data/blood.json; guide blood).'
  ),
  within(
    ['caffeine'],
    `\n- caffeine: what the user drank (log_caffeine; delete_caffeine removes a mistake): time (the instant drunk, its key), day (Paris), kind (${Arr.join(DRINK_KINDS, ', ')}), mg, note; one file each in data/caffeine/. caffeine_today and caffeine_vs_sleep estimate what is left in the body.`
  ),
  within(
    ['sleep'],
    "\n- meals: when the user ate (log_meal; delete_meal removes a mistake): time (the instant eaten, its key), day (Paris), kind (breakfast, lunch, snack, dinner), note; one file each in data/meals/. sleep_insights' dinner reads it, and the food diary's meals noted when eaten (a meal's first food; the meal log's same meal of the day wins)."
  ),
  within(
    ['nutrition'],
    "\n- food: what the user ate, from the app's own diary (the web app's /repas and the MCP; one file per day in data/food/; id an instant, time when it was eaten, Paris YYYY-MM-DD HH:MM:SS) and from their Yazio diary (the last 90 days, synced on its own every 30 minutes; one file per day in data/yazio/; id Yazio's UUID, time when it was logged, Yazio's local time: not reliably when it was eaten): day, id, time, meal (breakfast, lunch, snack, dinner), name, amount and unit (g or ml, portion for a recipe, NULL for a whole food or a quick entry), kcal, carb_g, protein_g, fat_g of the amount (NULL when not known: a macro not given, a product Yazio no longer knows; never 0). A day without rows: nothing logged, not nothing eaten. nutrition_today's eaten sums them."
  ),
  within(
    ['today'],
    '\n- the status periods are not in SQL: status (one file each in data/status/; morning_check reads them).'
  ),
  within(
    ['races'],
    '\n- races are not in SQL: list_races, get_race (files in data/races/: <slug>.gpx, <slug>.json, <slug>.plan.json).'
  ),
  within(['goals'], '\n- the goals are not in SQL: goals (file data/goals.json).'),
  within(['game'], '\n- the seasons are not in SQL: seasons (file data/seasons.json).'),
  within(
    ['experiments'],
    '\n- the experiments are not in SQL: experiments (file data/experiments.json).'
  ),
  within(
    ['nutrition'],
    "\n- the nutrition plan is not in SQL: nutrition_plan, and nutrition_today for a day's target and the weight trend against it (file data/nutrition/plan.json).\n- the body's measurements are not in SQL: measurements (file data/measurements.json)."
  ),
  always(
    "\n- strength_sets: a strength session's active sets, in order: activity_id (activities.sport = 'strength_training'), idx, start_time, category and exercise_name (Garmin's catalog keys, find_exercises: LUNGE / DUMBBELL_BULGARIAN_SPLIT_SQUAT; NULL when the watch did not know it), reps, weight_kg, duration_s, source ('connect': Garmin Connect's exercise sets, as corrected there; else 'fit': the watch's). In a workout of this app (activities.workout_name « Renfo X - … »), a set done a side at a time is two rows, left then right: count it once."
  ),
  within(['strength'], ' strength_history aggregates them.'),
  within(
    ['strength'],
    "\n- strength_log: the sets of the strength sessions noted in the web app (followed in its session player, /renfo/seance, or free, /renfo/libre), one file per session in data/strength/log/, and of those brought from Hevy's export (/renfo/hevy, all in data/strength/hevy.json): session_time (the instant it started; with idx, the key), day (Paris), finished, source ('program': the programme's session A, B…; 'home': a home session with a chair, e.g. chaise-jambes; 'free': no programme, session 'libre'; 'hevy': brought from Hevy, session 'hevy'), session, title, exercise (the one really done, also in the place of another: the programme exercise's id, its home variant's with _maison, the home exercise's, else the library's, e.g. barbell_bench_press, or hevy_… for a name of Hevy's the user kept; one movement may be there under two ids, which strength_history puts on one line), name, set_no, side (left, right or NULL: a set done a side at a time is two rows of one set_no, count it once), reps, weight_kg (each hand's for dumbbells), seconds (a hold), effort (easy: 3 reps or more left, right: 1-2, hard: none), target_reps, target_seconds, target_kg (what the app advised), equipment (barbell, dumbbell, kettlebell, machine, cable, backpack, ankle_weight, band, bodyweight). strength_history merges it with the watch's sets.\n- the strength programme is not in SQL: strength_program (file data/strength/program.json); nor the machines' settings (data/strength/machines.json: per exercise a note and its load step)."
  ),
  within(
    ['nutrition'],
    "\n- the supplements are not in SQL: supplements (file data/nutrition/supplements.json); nutrition_today says what to take on a day and each nutrient's daily average against its upper limit."
  ),
  always(`
- raw_files: the source files ingested (path, error).
- sync_runs: each sync with Garmin Connect: started_at, finished_at, ok, logged_out, account, since, files_written, warnings (JSON), error.

SQLite tips:
- Runs of the last 30 days: SELECT * FROM activity_summary WHERE sport LIKE '%running%' AND day >= date('now', '-30 days') ORDER BY day DESC
- Weekly running km: SELECT week, distance_km FROM weekly WHERE sport = 'running' ORDER BY week DESC
- One run's km at a glance: SELECT CAST(distance / 1000 AS INT) AS km, min(t), max(t), avg(hr) FROM samples WHERE activity_id = ? GROUP BY 1
- Pace from a speed: 1000 / speed seconds per km. Dates: date(), strftime('%Y-%W', day), julianday().
- One statement per call. Results are capped at ${MAX_ROWS} rows: aggregate instead of listing samples.`),
]

const dataModelOn = (on: ReadonlyArray<Feature>): ReadonlyArray<Piece> => [
  always(
    `Data: the user's Garmin history (watch, scale): every activity from its FIT file (laps, per-second samples) and Garmin Connect's summary, plus daily wellness (sleep, HRV, resting HR, body battery, readiness), weigh-ins and the Garmin calendar's planned workouts. Synced from Garmin Connect every hour (sync_status tells when; sync_now syncs at once and waits for it). The SQL is read-only; ${writesOn(on)}.`
  ),
  ...DATA_MODEL,
]

const SLEEP = `sleep_insights: what the user's own nights say about sleep, descriptive (associated with, not caused by): over the last nights (days: 30, 90, 365 or all, default 90) the nights by sleep onset (before 23:30, hour by hour to 02:30, after), by duration (under 6 h, half-hours to 8 h, 8 h and more) and by the training load of the day before (load, below), each with its count and, from 5 nights, the mean and t-based 95 % interval of sleep score, HRV, resting HR, body battery at wake and the morning's readiness ('few' under 5: draw nothing from it).
The plan: the plateau (the shortest duration bucket from which no bucket up to the best scores more than 3 points higher), the wake time anchored on the median of the weekday mornings, the bedtime (asleep by: wake − plateau sleep − median time awake, never past the end of the best bedtime bucket; Garmin measures no sleep latency) with a French sentence giving its numbers, the 7-night debt against the plateau sleep, and tonight's target (30 min earlier on a debt of 2 h, a night 1 h short, or a quality or long day planned tomorrow). The plan's meal_timing, from tonight's target: dinner_by (bedtime − 2 h, a common advice for digestion and reflux on modest evidence), breakfast_from (dinner_by + 12 h without eating, a convention rather than a proven threshold), light_from/light_to (10-20 min outside in daylight in the hour after the planned wake time: morning light advances the body clock, most useful to a late sleeper), each with a French sentence.
Dinner (from the meals log_meal writes, and the food diary's noted when eaten: a food noted another day sits at its meal's usual clock and is left out): nights, each night with a logged dinner (its last dinner in the 12 h before sleep_start; a meal between sleep onset and waking counts for nothing) with gap_s (that dinner → sleep_start) and fast_s (the last meal before sleep onset, that dinner or a later snack → the first meal in the 12 h after sleep_end; null when either is not logged), its sleep score, HRV and resting HR; gap, those nights by gap_s (under 2 h, 2 h to 3 h, 3 h and more) with the same count, means and 'few' rule as the other buckets.
Load: the nights by the training load of the day before (the night ending on day D follows day D − 1; the activities' training_load summed: none, under 100, 100 to 200, 200 and more), with the same count, means and 'few' rule; a night after a day older than the first activity known is in no bucket (its load is not known).
Regularity: the SD of bedtimes and wake times, social jetlag (Friday and Saturday nights' mid-sleep minus the others'), each evening of the week.
Tags (nights): journal notes about supplements or alcohol (source 'journal', with time and text) with the night after them (a day D is the night ending D+1), and the first days of the supplements file's sleep supplements (ashwagandha, magnesium, melatonin, begun by today): started names those begun that day, on the day's first supplements note, else on a row of its own (source 'supplements'). supplements: the nights since the earliest of the first such note and the first start, against the 28 days before, from 14 nights each side.
Times are minutes from noon the day before, Paris time (22:30 is 630, 06:15 is 1095).`

const NUTRITION = `The nutrition plan (data/nutrition/plan.json; without the file, the plan agreed on 2026-12-27): the kcal of a day without a session (base_kcal: in a deficit phase, and in maintenance or outside every phase), carbs per hour during a long day's run, protein a day, the loss aimed for in a deficit phase (kg a week) and the stall threshold, the target weight of the deficits, the phases (deficit, maintenance, surplus). A day's target is that base plus what each of its sessions burns beyond rest. Done: the watch's kcal less the resting ones of its minutes (a whole day's, the median of the last 28 days' total less active kcal, over 1440). Planned, or done without the watch's kcal, it is an estimate: its minutes (else its km at the user's pace, else their usual length) at the median rate of their last 5 sessions of that sport in 90 days, or, under 3 of them, at the sport's METs (Compendium of Physical Activities 2024). A session done replaces the one planned; a day gone counts only what was done; breathing and meditation are no session, and the day's other active kcal are never counted (the watch counts too many). A day's type comes from its activities once there are any, else from its planned workouts: long = 75 min or 15 km of running; quality = 20 min in HR zones 4-5 once done, or planned with a quality word in its name or description (tempo, seuil, threshold, fractionné, VMA, intervalles, fartlek, côtes), an HR target above zone 4's floor (the latest run's hr_zone_bounds), an HR zone 4-5 target, or repetitions (a repeated interval with a pace target, or of 1:00 or 200 m at least: not strides); easy = any other session; rest = nothing. The weight trend: one weigh-in a day (the morning's), the 7-day mean, its least-squares slope over the last 28 days of the current phase (only means whose 7 days are all in the phase); it takes 4 weigh-ins and 14 days of means, else too-few.
A gain is a surplus phase with its own base_kcal, gain_kg_per_week (min and max) and target_kg, above the weight, all three agreed with the user, like its days and its place between the other phases. Its base_kcal starts from the maintenance's plus the middle of gain_kg_per_week × 7700 / 7 (220 kcal for 0.15 to 0.25 kg a week), beside the 10 to 20 % over the maintenance that papers advise; then wait for two weeks of trend, and change it by 100 to 150 kcal at a time. Its target is the day's until a deficit begins: the maintenance after it holds what was reached. The user changes its two bounds alone on /nutrition/phase.
nutrition_plan: the plan agreed with the user, and saved: false when it is the default (no file yet). set_nutrition_plan replaces it, sent whole (as nutrition_plan returns it), once agreed with the user, and returns the plan saved.
nutrition_today: what the nutrition plan says on a day (Paris; today by default, e.g. tomorrow's long run): the day's type and why (from what was done, else planned, else nothing), its target (kcal, the sum of base_kcal and the kcal of sessions, each with its sport and estimated: false for the watch's own figure; protein, carbs per hour during a long run), the current phase, the weight trend (kg_per_week over its window, negative = losing, with the weigh-ins in it up to that day; too-few when there are not enough) and its status: on-track (losing within the plan's range; in a surplus, gaining within the phase's), too-fast (losing more than its max: muscle and injury risk; in a surplus, gaining more: mostly fat), slow (less than its min), stalled (less than stall_kg_per_week once the phase is stall_after_days old; never in a surplus), too-few (not enough weigh-ins to say), maintenance, no-phase; and the latest weigh-in.
Supplements: the day's intakes by moment, every supplement not stopped with its schedule (dose or off that day with its next dose day, upcoming with its start), and totals: each nutrient's daily average from totals.from (once every supplement not stopped has started) with its upper limit (scope supplements = from supplements alone, total = food included), status over / under / no-limit, and a caution where one applies.
Peak: the lean mass of the last 14 days' weigh-ins with a fat % (weight × (1 - fat %), the Withings impedance scale: its fat % is ±5 points, bia_kg is the peak range under that error), the peak weight range at 10-13 % body fat assuming the lean mass is kept (10 % is the floor: never aim below it; low energy availability, RED-S, is the risk under it), and the day's target as the near one (the plan's target_kg, or the last gain's until a deficit begins); each with its gap, its way (down or up) and, at the pace under way (the plan's loss, or the gain's), the weeks and dates (fastest, slowest; no-pace when what is under way does not go there) and where they fall against the current deficit phase's end (deficit: within = both dates before it, fastest-only = only the fastest, after = neither; null outside a deficit phase). too-few: fewer than 3 weigh-ins with a fat %; no-weigh-in: none in 14 days.
Levers, ranked (room, then untracked, then fine, then no-data; the biggest kcal effect first): rest days (days without a session in the 28 before the day, today's for a day to come), breakfast (the pastry swap), batch-cooking (one more portion at dinner for the next day's lunch), frozen-veg (plain frozen vegetables, legumes in place of pasta), snack (a late-afternoon snack out of dinner's share, then a light dinner well before bed), protein (what was eaten per kg of weight once 7 days count, below, else the plan's, against 1.8 to 2.2 g/kg, 1.6 to 2.2 in a surplus), strength (sessions in the 8 full weeks before this one, 2 a week wanted), running (km a week over those weeks against a first marathon plan's 24 km first week), steps (a day over the 28 days), sleep (hours a night over 28 nights, and bedtimes after 00:30 Paris time); each with its measured value and window, its kcal_per_day effect when it is energy, and a French sentence. In a surplus, those that count kcal to lose are left out.
Protein: what was eaten a day over the 28 days before the day, today's for a day to come (from, to): noted, the days that count (each food gives its protein, and the kcal reach half of that day's base_kcal: a breakfast alone is not a day), and mean_g, their mean, null under 7 such days.
Eaten: the food table on the day (the app's own diary and the Yazio diary): logged (false: nothing logged, not nothing eaten), its kcal, carb_g, protein_g and fat_g, partial (the totals a food of the day does not give: each is at least what it says, so say « au moins »; kcal partial makes what is left of the target at most), and its meals (breakfast, lunch, snack, dinner: their totals, partial and entries: id, name, amount, unit, kcal, carb_g, protein_g, fat_g; an entry whose id is an instant is the app's own, delete_food removes it, a UUID is Yazio's); eaten_days: the week up to the day, oldest first, the same totals per day. Compare them with target (kcal, protein); a day still going is not over.
Measurements: the body's in cm (waist, chest, shoulders, left_arm, right_arm, left_thigh, right_thigh, hips), noted by hand on the web app's /nutrition/mensurations or by log_measurement, at most one entry a day. Each part is followed by itself: measurements tells its latest value against the last time it was taken, whatever day that was.
Ideas: a day of breakfast, lunch, snack and dinner for the day's target from a small catalogue (per-100 g kcal and protein from the ANSES CIQUAL table; no oven, lunches in a box), its portions scaled (scale, ${SCALE.min} to ${SCALE.max} of the recipes' own) to within ${KCAL_TOLERANCE * 100} % of the target's kcal with at least its protein: each meal's slot, name, portions (food key and g), kcal and protein_g, the day's kcal and protein_g (the sums of the meals'; a long day's carbs during the run are not in them); kind none when no combination fits.`

const SUPPLEMENTS = `The supplements (data/nutrition/supplements.json; without the file, none): each one's name, brand, what one unit is (gélule…), its intakes (moment: breakfast, lunch, dinner, bedtime or run, and the units each time), its contents per serving (serving_units units): nutrient slugs with an amount in g, mg or µg (vitamin D in µg: 1 µg = 40 IU) and the salt or extract (form), its rhythm (every_days: 1 = daily, N = every N days counted from start, its first intake), start and stop (its last day) and a note. A product taken at lunch and at dinner is one supplement with two intakes. The nutrient slugs ${Arr.join(Rec.keys(UPPER_LIMITS), ', ')} are checked against their adult upper limit (EFSA) and ${Arr.join(Rec.keys(CAUTIONS), ', ')} carries a caution: write them exactly so.
supplements: the list as set_supplements writes it, and saved: false when there is no file yet. set_supplements replaces the whole list at once (as supplements returns it, without saved), when the user starts, stops or changes one, and returns the list saved. nutrition_today says what to take on a day and each nutrient's daily average against its upper limit.`

const STRENGTH = `The strength programme (data/strength/program.json; without the file, the runner's programme agreed on 2026-11-24): sessions a week (2; 6 at most), hours between two sessions that work the same muscles (48), the pain rule (an exercise loading a structure pinned on the body map with a pain of threshold/10 or more in the last days takes its regression: 3/10 over 14 days), the phases tied to the races (base, build, taper, mont-blanc: their doses and their volume, a taper's sets halved; a day in none is a recovery week without sessions), the sessions (A: heavy and slow for the patellar tendon and the quads; B: hips, posterior chain, core, pogo hops in the build; each with an optional place: best at the gym, either, or at home, and why) and the exercises: French name, Garmin's catalog key (match exact, or closest when the catalog has none: the step's note on the watch names the real exercise), the base dose and the build's and Mont-Blanc's (sets, reps or seconds, tempo down-pause-up, load cue: RPE, reps in reserve), per_side, rest, primary and secondary muscles as the anatomy model's structure ids (body_history's), how to do it, its regression, a home variant (maison: a chair and the body weight; its name and Garmin key, and when they differ its load cue, reps or seconds, tempo and cue) or null when the same works at home, and optionally equipment (barbell, dumbbell, kettlebell, machine, cable, backpack, ankle_weight, band, bodyweight: what the load is on when the load cue does not name it) and start_bw (the first session's load as a share of the body weight, each hand's for dumbbells, when the cue gives no kg): the web app's session player advises each set's load from them and from the logbook.
strength_program: the programme agreed with the user, and saved: false when it is the default, whatever its sessions a week: the web app's page changes that number alone. set_strength_program replaces it, sent whole (as strength_program returns it), once agreed with the user: every muscle must be a muscle or tendon of the anatomy model (refused with the closest ids), every Garmin key in the catalog (find_exercises). It returns the programme saved.
strength_history: the strength sessions done: the watch's (activities of sport strength_training, their sets in strength_sets) and the logbook's (the web app's session player, free sessions and those brought from Hevy, strength_log: it wins over the watch's sets on the same day). The sessions per week (Monday) against target, the sessions asked or, when fewer, those a week can hold with the days between two; sets, this week's by muscle group (from its Monday to its Sunday, the most first): a set counts 1 for each group its exercise works first and a half for each it works too, easy sets left out, unknown counting those of exercises whose muscles the app does not know; the total, per exercise (the programme's, then any other done twice) its progression session by session, the watch's all and the logbook's of those weeks (sets, reps, top load, Epley's estimated 1RM from 1 to 12 reps, volume = Σ load × reps, seconds held: the sets, reps and seconds are one side's for an exercise done a side at a time, the volume both sides'; a logged exercise without an exact Garmin key is JARVIS/<ITS_ID>), the last session by exercise (summary: its sets in words; sets: its rows, a side each), and logged: the logbook's last 10 sessions (day, title, minutes, null for a free session noted in one go, per exercise its sets in words, volume). A machine taken, the player offers another exercise of the same muscles for the sets left, never one that loads what hurts: they are logged under the exercise really done, and the programme does not change. A free session, or one brought from Hevy, counts in the week and leaves the programme's order as it is; the import (/renfo/hevy, the web app's alone) skips the days the logbook already has, warm-ups and cardio. A last time more than 90 days ago is no start for a load. The player advises each next load by double progression (every set at the prescribed reps without a hard one: one step up; a set 2 reps short: one step down; else the same; a new rep target carried by the estimated 1RM and the cue's reps in reserve).
schedule_strength: places a week's strength sessions around its runs and pushes them to the Garmin calendar as strength workouts (create_workout's, one per session, scheduled on its day). Rules: never the day before a quality session or a long run (from planned_workouts and the runs done, judged as nutrition_today's day type), never on the long run's day, best right after the quality session (hard days hard), then an easy day, then a day without a run; the days between two strength sessions, the neighbouring weeks' included: min_hours_apart rounded up to days, shared out over the sessions between two that work a muscle group first in common (one day when none do: six sessions a week of muscles that take turns have a day each); never a past day; sessions already done or in the calendar that week count toward the target. Sessions follow the programme's order after the last one named "Renfo X - …". Each session carries the pain rule's regressions (also in the workout's description on the watch). A day that already holds a calendar entry gets a warning (two scheduled workouts a day can stop the watch offering the run): the push refuses it unless allow_shared_days, and checks every session before pushing any (it builds, its name is not in the library already, its day is free in Garmin's calendar): one refused, none is sent. variant maison: the home variants. dry_run: true returns the proposal and the exact workouts (Garmin's JSON, the steps as the watch shows them), sending nothing and calling nothing on Garmin.`

const RACES = `A race is its GPX course (data/races/<slug>.gpx), its facts (name, date, start time, aid stations, cutoffs) and the plan written by plan_race. The course is resampled every 25 m (altitudes smoothed over ±50 m) and cut into climbs (≥ +3 %), descents (≤ −3 %) and flats, 5 km at most, numbered from 1. km_effort = km + D+/100. The prediction carries the user's best run of the last year (least moving time once scaled with Riegel 1.06, on its grade-adjusted distance) to the race's grade-adjusted distance (Strava's 2017 GAP curve: −9 % ≈ 0.88, +10 % ≈ 1.49), then splits it over the segments by effort; a planned pace replaces its segment's time. The grade curve is Strava's population fit, not the user's: their runs are flat, so nothing here checks it on steep grades. It knows nothing of technical terrain, walking or heat: adjust with planned paces. Gels: one every gel_carbs_g / carbs_g_per_h hours.
list_races: the user's target races, by date: slug, name, date, km, D+, D−, km-effort, whether a plan exists, the predicted finish (seconds). A race whose files cannot be read is listed with its problem.
get_race: one race in full: its facts, totals (km, D+, D−, km-effort, lowest and highest point), its segments (km from–to, D+/D−, net grade, km-effort, equivalent flat km) each with its plan entry, the fuel numbers, and the prediction: the reference run, per segment its time, start and end (seconds from the start, clock times with a start time), gels and water; the passing times at aid stations and cutoffs (with the margin to each cutoff); the gels on the timeline. warnings: plan entries whose segment changed (not applied), points past the finish. prediction is null without a run of 3 km or more in the last year.
add_race: adds a target race from its GPX text (a track or a route; without altitudes they are read from the elevation tiles: a local area of data/terrain holding the course, else AWS Terrain Tiles), with its facts: name, date, start time, aid stations (km, name, what they offer) and cutoffs (km, clock time). Its slug is its name and year; a taken slug is refused. With slug: that race's facts are replaced (send them all), and its course too when gpx is given (a plan whose segments then moved is not applied until plan_race again). A course written starts downloading, in the background, the race page's map area from IGN (relief and aerial photos around the course, a few minutes). It returns the race as get_race.
plan_race: writes the user's plan for a race, replacing the last one: per segment (get_race's numbers) a target pace ("6'05/km" or 365 s/km, 2'00 to 60'00 a km; its time then replaces the model's) or heart-rate band, what to eat and drink there, notes; and the race's carbs per hour, grams per gel and water per hour. Write it once agreed with the user. It returns the race as get_race, with the new times.
create_course: a private course (a route the watch guides along, with its elevation profile) in the user's Garmin Connect account from a GPX, sent to each watch that takes courses, as Connect's "send to device" does. gpx: a race's slug (list_races: its course) or a .gpx file of data/, e.g. data/gpx/2026-08-04-boucle-du-parc-4-6-km.gpx (data/gpx holds the user's runs exported as GPX). The path must stay inside data/. The GPX's own altitudes are kept (a point without one gets its neighbours'); without any, Garmin computes them. A course with the same name already on Connect is refused (delete it first). dry_run: true reads the GPX and the watches and returns the exact requests, sending nothing. It returns the course id, its distance, whether Garmin kept the altitudes, the watches it was sent to and the device messages queued for them.
delete_course: deletes one course, named exactly: its course_id (list_courses) and its exact name, checked against Garmin before anything is deleted. One course per call, never by pattern. A course created seconds ago can answer "rate limiting" (Garmin's lock while it prepares the course): try again in a minute.`

const GOALS = `A goal (data/goals.json) is a title, why, by (its date), a measure (label, unit, start, target, at most one value a day; the start is never the target) and at most one method followed; the ones before it stay, each with its last day (until). milestones: results on the way (text, by: its date, done: the day it was reached; twenty at most); next_step: the one thing to do next. priority: focus, in front (two open goals at most, a third is refused), maintain, only kept going, or null when it was never said. result_after_days: how long a method is given to move the measure (28 when it was never said). A method is a name, why and 1 to 3 actions: a text, a cue (when it is done), times a week (1 to 7) and a check read from the app's data, or none for a tick by hand, which may have a dose. The checks, each at least its number: steps (Garmin's day), sleep_h (the night ending that day), active_min (moderate + vigorous minutes), meals_logged (the day's distinct meals noted, food diary or meal log), protein_g (the food diary's, counted when every food of the day has its protein); and bedtime before a clock (on the noon axis: 00:30 is after 23:00; on the clock itself is on time). meals_logged and protein_g only while nutrition is on: a new one is refused while it is off, and one chosen before says nothing of any day, unknown and never missed. A day without a step is a watch not worn: steps and active_min unknown. There is no « at most »: a day nobody noted would keep it.
Dose: how much one time of an action ticked by hand is: unit (min, pages; every spelling of minutes is saved as min), target, short (under the target, the version of a bad day) and step (what the target goes up or down by). A tick's amount is that day's total, not what to add to it, in the unit of the dose the action had that day; without one, the whole target. An action with a check has none: its data already say how much.
A day's state, per action: kept (ticked, with no dose or from its target up, or its data meet the check); saved (ticked under the target, from the short version up); kept and saved are days done; open (today, not done yet: not a miss); unknown (no data, or a day of an ill status period, nobody judges a method on a fever, or of an injured one for a goal that needs the body: needs_body as save_goal set it, else true once an action of its methods read steps or active_min; a trip and a holiday excuse nothing); missed (any other day since its first); a day missed may have a cause said by the user (log_goal's skip_reason: forgot, no_time, tired, too_long, unclear), and stays missed; before (before its first day, and that day itself when it went by undone: chosen in the evening, an action asks nothing of it; for sleep_h and bedtime its first day always, that night was over).
Rate: per action, blocks of 7 counted days (done, missed, unknown) going back from the latest; in a block with k known days, due = times a week × k / 7 rounded to the nearest, 0 when fewer than half are known; done = the days done, at most the due. The 7-day rate is the first block, the 28-day rate the first four, a tried method's all of them, over every form its actions had (each over its own days); a tried method's last day counts like the others when it was replaced (ended: replaced, a whole day), and is open unless done when it was closed with its goal (ended: closed, that day was not over); a method's rate is Σ done / Σ due, null when nothing is due. streak: the days in a row an action was done, up to today or yesterday, the unknown ones skipped, however far back. week_volume, for an action with a dose: over the last 7 days, today included, done, every amount added up, even one under the short version, and due, the times due over the days known, each of the mean target those days had.
Calendar weeks, Monday to Sunday, over every form the action had, each day judged by the form of that day: due = times a week (the least a form of that week asked) × known days / 7 rounded, never under what was done; today and the days to come are known, not done yet. this_week: the running one. series: the finished ones since the action began. A week with all it asked done is held and adds one to weeks; one not held takes a joker, when there is one and a row to save (joker: the row stays as long as it was), else ends the row (lost), or with no row to end changes nothing (missed); one with fewer than half of its days known is passed over (passed). Four weeks in a row at 80 % or more earn a joker, two kept at most (jokers). last: the last finished week, its days, its rate and how it stands.
Verdict, the first that holds (settled: the days since the method began or one of its actions last started again; age: the days since the method began): early, settled under 7; unknown, nothing due in the last 7 days; change (not-followed), settled 14 or more and both rates under 50 %; change (no-result), age result_after_days or more, the 28-day rate 80 % or more, and the measure has not moved: what is left to go (nothing once the target is reached or passed) is no less at the latest value noted after the method's first day than at the last one on or before it (or the start), something is still left, and no milestone was reached since the method began; keep, the 7-day rate 80 % or more; adapt, its weak action (the lowest 7-day rate, the first when equal). progress.share = (latest − start) / (target − start), from 0 to 1.
nudge: the one thing to say next, the first of these that holds, null when none does; it changes nothing by itself. Ill today (or injured, for a goal that needs the body): a challenge under way, or nothing. A goal at maintain is asked nothing and has no lever. The days of a trip, a holiday or an illness say nothing of what is asked at home: they are left out of all that follows but ask, and nothing is said when fewer than half are left.
- challenge: seven days of trying something on one action. rate: done, of its times a week over the days known, its first day counted, a day away done all the same too (under use_short every day away counts); whole: true when only the target reached counts (lower_target); open: the days that can still be done, today until it is, or until last night is read for sleep_h and bedtime; until: its last day; before: the seven days before it; state: active; won (as soon as it has all it asks) or expired, on the day over. With fewer than half of its days known it is not said, and tried nothing. Said while it runs, then for 7 days; the user starts one from the web page.
- ask: an action ticked by hand can no longer have all its calendar week asks, half of whose days are known: the last day it went by undone with nothing noted of it, whose cause to ask the user, once a week for a goal whatever the action, then log_goal's skip_reason. Never of a week a trip cost.
- comeback: since a change (a form, a challenge or a method begun), two blocks of seven days in a row at 80 % or more, after under 50 % over the four before it; said for 7 days under its method, as long as the last 7 hold.
- lever: a fact counted, the idea to try, what stays (line), and what it changes in the file (change: an action's new form or another goal to maintain; null: nothing). The first rule that holds for an action under 80 %, the weakest first, while the verdict is adapt or not-followed: use_short, away today and four at least of the seven days from it; the same cause said three times in 28 days (forgot: anchor_cue, no_time: move_slot, tired: avoid_heavy_days, too_long: cut_dose, unclear: define_next_step); lower_target, over 14 days 70 % of the times done and under 55 % of the amount, even under keep; narrow_focus, the goals in front ask more minutes a week than they had in any of the last four, and this one is under 80 % over its last 7 days at home; define_next_step, milestones and no next step, under 60 % over these 7 days; auto_short, over 56 known days 30 points less on the days after a night under 6 h 30 or with a hard or long session. Not again while a challenge tries it, nor within 28 days of the day one was over. A fact is never a cause. followed.lever is that same one, given even while the nudge has something else to say first; null: nothing to try.
- step: one step of a dose, on its action. Read on the 14 days before today, once the action has kept its present form that long. whole: the times the target itself was reached (a day saved is not one), of those due. Under 40 %, down a step, and no lower than one step over the short version; at 80 % or more, up a step, only while the verdict is keep, never for a goal at maintain, nor back to a target given up less than 56 days before. One at a time, down first. Once the user says yes: adapt_action, the whole action with the new target.
pace: where the present pace leads at the goal's date, an estimate: kind measure, the measure's own trend; else kind volume, what the last 28 whole days gave, a day at home and well on average, carried on until then. Null before 28 days of the method, without a date to come, for a closed goal, when nothing was done, when an action took up or gave up that unit since the first of these days, or when more than half of them were away or ill.
A goal that is not sport can have a screen of its own on the web page, blocks the person arranges there (data/screens.json); no tool reads or changes it, and what is answered in it is theirs.
Adapting an action changes it in place (same id, same history), counted from that day. When its dose alone changed (another target, a dose added or taken away, the same unit), it goes on instead: its rates, its streak and the days to tick are those of before, each day judged by the dose it had. Another unit starts it again, and drops today's tick with its amount; a dose taken away leaves today ticked when what was noted had saved it. The form it had stays with its last day, the day before (a form begun that same day leaves no trace, nor does the challenge begun with it): forms (former, for a method tried) gives each one, the present last (until: null), its share over its own days, and last, its last 14 whole days, those away or ill left out, null when it had fewer: compare two forms by last only, over equal lengths. A new method sends the one followed to the tried, until the day before; one begun that same day is replaced without a trace, its ticks with it. A tick: today or the 28 days before, never before the day the action is counted from (since), never on an action with a check, and never an amount on a day it had no dose. Closing: reached or dropped, with its day: its adherence stays as of that day, without a verdict, and nothing else changes until it is reopened; reopened on a later day, its method goes to the tried, until the day it closed, and starts again that day.`

const inTurn = (steps: Steps, per = 1) =>
  Arr.join(
    Arr.map(steps, (step) => `${step / per}`),
    ', '
  )

const PROGRESSION = `How far each domain has come (the web app's /progression page), worked out again from the recorded days at each read: nothing is stored, so putting a day right puts it right. Each domain stands on its own: never add them up, average them or compare the user with anyone.
pillars: a level from 1 to 10 a domain, two a tier (Débutant, Régulier, Solide, Avancé, Maître), by the one measure that leads it. What levels 2 to 10 ask of it:
- goal (each open goal that is not of the body): its hours since it began, under every method it had, the minutes too few to save a day included: ${inTurn(PRACTICE_STEPS, 60)}; its times when no action of it was ever counted in minutes: ${inTurn(TIMES_STEPS)}. And that many milestones reached: ${inTurn(MILESTONE_STEPS)}.
- endurance: the hours of the last ${RANK_DAYS} days on foot, on a bike, in the water, rowing, on the elliptical, at cardio, on stairs, snowshoes or cross-country skis (not strength, HIIT, climbing nor yoga): ${inTurn(ENDURANCE_STEPS, 60)}.
- strength: the sessions of the last ${RANK_DAYS} days, the logbook's, and the watch's on the days without one: ${inTurn(STRENGTH_STEPS)}.
- recovery: the nights of 7 h or more of the last ${NIGHT_DAYS} days: ${inTurn(NIGHT_STEPS)}.
A level of the body falls after a quiet month or an illness: it says what the last days hold, no more. progress: how far on the way to the next level, under 1 until it is reached; gate: what that level asks, in one sentence; done: what was done, in one sentence, null while nothing stands out; window: the days read; metrics: the measure that leads, a goal's milestones, then those that move nothing (weeks with a session of endurance out of ${RANK_WEEKS}, VO2 max, estimated strength over the body's weight, days of 8,000 steps, days with a meal logged), each once it has data.
records: goals, for each open goal practised: best_week, from its Monday (minutes and the times that gave them, or times alone when nothing is counted in minutes), the first when equal; longest_row, the most calendar weeks held in a row (a joker's week adds none), null before the first; longest, its longest session. lifts, for each exercise: the heaviest load lifted (a set missed is none) and the best estimated maximum, null when it is under that load.
feats: six rare ones, those of a goal while goals is on, those of strength while it is. state: earned (on: the first day the data earned it), under_way (now of target, the closest to it) or unmeasured (nothing measures it yet); detail: what it asks, or what was done. first_boss: a milestone reached. habit_anchored: four finished weeks in a row at 80 % of what a goal asks, each read under the method and the times a week it began with, each of its days by what was asked that morning (a change counts by the days after it alone); passed over: a week mostly away or in bed, or short of it with a method begun in it; a week the goal was closed for is lost, one it was closed in is read up to that day, from four days on. comeback: a lost rhythm found again after a change (guide goals, nudge), its weeks and the four before it read the same way, once the second is over. hours_100: 100 h on one goal, once that day is over. strength_15bw: an estimated maximum of 1.5 times the body's weight (the last weigh-in up to that day, within 30 days) on a lift of several joints, once that day is over. strength_block_8w: the sessions a week the programme asks, eight finished weeks in a row, a week partly in bed, hurt or away asked its share, one mostly so passed over.`

const SEASONS = `
Seasons (data/seasons.json): a season is a name, from and to (28 to 112 days, both included, none of another's), the goals in front (focus_goals, two at most: a list of its own, that changes nothing in the goals), its tests (bosses, six at most: races, and milestones of a goal), a note and, once it is over, a review (summary). Nothing else of it is stored: what follows is worked out at each read, up to its last day and no further, so that it says the same a year after, but for a day put right since, or a goal that needs the body since (its days injured are then left out). A part of the app that is off hides what a season has of it, and takes nothing away.
seasons without id: head: the season under way, else the next one, else the last one over; ahead: the others to come, the nearest first; past: the others over, the latest first.
- time: state (ahead: in_days; active: week, the one under way, and left, the days after today; over) and weeks, counted from its first day, the last one what is left.
- bosses, by day. defeated (on, time_s): a race by a run on its day over 90 % of its distance or more, the closest to it, its elapsed time the race's; a milestone by the day it was reached; as soon as it is known, up to the season's last day. Else ahead (in_days, null without a day) until its day or the season is over, then missed. missing: that race or milestone is no longer there. day: the race's or the milestone's own as it is now, null for a milestone without one, which may be won up to the season's last day. prep: what was done since the season's first day, up to a race's eve or a milestone's day (the day it was reached, once it is), and never past the season's last day, out of what is asked (asked: null once no more is asked than done): the days with a run, done or planned (runs), or the minutes or the times of the milestone's goal out of what its methods ask over these days, no illness nor trip taken off. later: the season has not started.
- choices: what a season may take, by ref: the goals, the races, the milestones; until: a race's own day, the day a milestone was reached or its goal closed, null while open. What is added must be open on the season's first day, and a milestone have a date (day); what a season already had stays, whatever became of it.
seasons with an id, once it is over: focus; held, for each goal in front something was asked of: rate, the times held (done) out of those asked (due) over the season, each week read as for habit_anchored, no week making up for another, the days left at the end asked their share; unit: sessions when every action had a length in minutes, days when there was one action at a time, else times; changes: for each action of the last method followed, as of that method's own last day in the season (the goal's, once it is closed), its last change made after the first day, the two forms each over its last 14 days, before as it was asked on the first of them, after as on the last, when both can be told; another short version, step or check alone is no change, and is told beside one (what came after a change was not caused by it; more held of less asked is no progress). bosses. records: a goal's best week or longest session, a lift's heaviest load, reached in the season over an earlier, lesser one; a week counts by its Monday.`

const { points, minutes, ms, bpm, steps, kg_a_week, percent, minutes_a_week, times_a_week } =
  Rec.map(GAUGES, ({ least }) => least)
const leastSaid = (metric: Metric) =>
  `${LEAST[metric].before} before and ${LEAST[metric].during} during`

const EXPERIMENTS = `An experiment (data/experiments.json) is one change tried on oneself over some days, judged by one measure against the days right before: title, intervention (what changes), hypothesis (what it is to tell), measure, from, days, baseline_days. One at a time. All of it is fixed as it is saved, and nothing is compared before its last day is over: until then its state gives counts alone. Never work its averages out on the way, with sql or another tool, nor say how it is going: what one sees then decides when one stops. No result is stored: it is worked out from the days at each read, so that a day put right later puts it right; the decision stays. Both periods are read the same way, over days that are over. The days of an illness are left out of both (ill), never those of a trip, nor of an injury but for a goal that needs the body. before and during are rounded once; gap is their difference.
- sleep_score, sleep_h (in minutes), hrv, resting_hr: the average. A day has the night after it, the row of the next morning in daily: what changes on a day touches that night, not the one before.
- steps: the average, a day without one left out. weight_slope: the slope of the first weigh-in of each day (Theil-Sen).
- goal_adherence: the times done of those asked, each day by the method and the form it had, the day of a change as any other. goal_volume: what was given a week, in minutes, or in times once one of them had none. An action read from the night (bedtime, sleep_h) has the night after its day here too, and a day one of the actions has no data for is not counted. A goal asked less grows more regular without more being done: asked says so (less, more; null: the same, or more of one and less of another), by its times a week, its doses, their short versions and the bar of its checks (a later bedtime, fewer steps), never by an action made easier in words alone: read its volume too.
The least measures: ${leastSaid('sleep_score')} for sleep_score, sleep_h, hrv and weight_slope, ${leastSaid('steps')} for the others; under it on a side, too_few. The threshold: ${points} points of sleep_score, ${minutes} min, ${ms} ms, ${bpm} bpm, ${steps} steps, ${kg_a_week} kg a week, ${percent} points of goal_adherence, ${minutes_a_week} min or ${times_a_week} time a week. says: keep, a gap of the threshold or more on the better side (more; less of resting_hr); drop, on the other; inconclusive, under it, and always for the weight, where neither side is better by itself. The threshold is the least gap worth a habit, never a proof nor a cause: where nothing changes, nights alone pass the sleep score's on the good side about one time in five over 14 days, one in seven over 28. Say « associated with », and ask what else changed. A reference that holds the days of an earlier experiment mixes both.
The user decides: kept from the day after the last one, dropped at any time. move: on the day one is kept, judged by an open goal of a single action, when its words name one alone of the moments the app offers, that action and what adapt_action would write; null else.`

const CAFFEINE = `Estimates, not measurements: caffeine left = Σ mg · 0.5^(hours since / ${HALF_LIFE_H}), with EFSA 2015's mean adult half-life of ${HALF_LIFE_H} h (anyone's own lies between ~2 and ~10 h). EFSA 2015's limits for a healthy adult: ${DAY_LIMIT_MG} mg a day, ${DOSE_LIMIT_MG} mg at once. Bedtime is tonight's from sleep_insights (its plan's tonight; bedtime_source kind 'tonight'), else ${clock(DEFAULT_BEDTIME_MIN)} in Paris while the nights are too few (kind 'default', with sleep_insights' reason). cutoff: the latest a standard ${STANDARD_COFFEE_MG} mg coffee is down to ${BEDTIME_LEFT_MG} mg at bedtime (bedtime − ${HALF_LIFE_H} h·log2(${STANDARD_COFFEE_MG}/${BEDTIME_LEFT_MG})), for a coffee alone; one_more: the same with what the body already holds counted, what the web app shows as "dernier café", null once it is behind now or when what is drunk already leaves more than ${BEDTIME_LEFT_MG} mg; rule_cutoff: Gardiner et al. 2023's meta-analysis, coffee at least ${RULE_HOURS} h before bed. Instants are UTC (at, time), each with its Paris clock (clock).
log_caffeine: a drink with caffeine the user had ("un double expresso à 15h"): its kind, and its time when it was not just now. It is written to its own file in data/caffeine/ and shows on the web app's Café card and /cafe page. mg defaults to the kind's: ${Arr.join(
  Arr.map(DRINK_KINDS, (kind) => `${kind} ${DRINKS[kind].mg ?? '(give mg)'}`),
  ', '
)}. Refused: a day without a time, a time in the future, custom without mg. It returns the intake as saved (its time is the key delete_caffeine takes). delete_caffeine deletes one intake logged by mistake, named by its time: its file goes, then its row.
caffeine_today: a day's caffeine (Paris; today by default): the intakes (with their Paris clock), total_mg and over_day_limit, strong (intakes over ${DOSE_LIMIT_MG} mg at once), now_mg (left in the body now), bedtime and bedtime_source (where it comes from), bedtime_mg (left at bedtime), cutoff and cutoff_passed, one_more, rule_cutoff. short_night: last night's sleep (the daily row of the day, the night ending that morning) against ${SHORT_NIGHT_H} h: unknown (not synced by the watch yet), fine (sleep_h), short (sleep_h, and warning: true from ${SHORT_NIGHT_INTAKES} intakes that day, when the web card warns that caffeine masks the tiredness without repaying it and pushes bedtime later, and that short sleep raises intake by about ${SHORT_SLEEP_EXTRA_KCAL} kcal a day, Al Khatib et al. 2017). Another day than today (day): its intakes and total, its bedtime at tonight's clock, the night ending that morning; now_mg, cutoff_passed and one_more are against now.
caffeine_vs_sleep: each night fully tracked (from the second day after the first intake), the caffeine left at its sleep onset (Garmin's sleep_start; the time it took to fall asleep is not in the data) and the last intake in the 24 h before, with the sleep score, HRV, resting HR and deep sleep (nights). comparison: the nights with more than ${HIGH_MG} mg left against the others, n and means per measure, diff = high − low; too-few under ${MIN_NIGHTS} nights a side (and per measure). An association, never a cause: say "associé à".`

// What a pinned pain's kind and when mean
const MORNING = `morning_check: the home page's « Ce matin », one answer for the web and the MCP. Its parts: verdict (today's night against the 28 nights before: HRV and resting HR each off its normal once past its limit, the larger of a floor (4 ms, 3 bpm) and one SD; green with both in, orange with one off, a measure missing or Garmin's recovery over 12 h, red with both off; no-night before the sync, too-few under 7 nights), sleep (the sleep analysis's plan: last night, the 7-night debt, tonight's bedtime), pains (body map, the last ${PAIN_DAYS} days, worst ${PAIN_CAP}/10 or more; zone by the anatomy model's region: lower_limb, trunk (the back, the neck, the chest, the abdomen) or unloaded (the head and the arms, which a run does not load), unknown counts as lower_limb; trend: its latest note against the one before it), status (the heaviest period active: ill, injured, travel, holiday), today and tomorrow (the calendar, typed as the nutrition plan types a day; each session easy, quality, long or strength, done once a session of its sport is; tomorrow.blocked: an illness or an injury covers that day), strength (the programme's session, its moves).
The decision, per session still to do, the first rule that matches (rule is its id), the day's action the heaviest (do < lighten < swap_easy < rest):
- ill: rest, to move to the next free day after the illness (any illness; the symptoms are not recorded).
- red: rest, to move to the next free day.
- injured-run: no run (rest, not moved).
- pain-stop: a lower-limb pain at ${PAIN_STOP}/10 or more on its latest report: no run (Silbernagel 2007's ceiling).
- injured-strength: lighten, sparing the region of the pains noted; with none noted, ask the athlete what to avoid before loading.
- held-hard: orange or no verdict, a quality or long session: swap_easy, ${EASY_SWAP_MIN}' easy (never longer than planned).
- held-strength: orange or no verdict, strength: lighten (sets halved, the eccentric and plyometric exercises and those that load a painful region done as their regression).
- pain-strength: any pain at ${PAIN_CAP}/10 or more over ${PAIN_DAYS} days, strength: lighten, its exercises that load the painful region (the structure, or its region of the anatomy model on its side) done as their regression.
- pain-cap: a lower-limb pain at ${PAIN_CAP}/10 or more, or a back or trunk pain at ${PAIN_STOP}/10 or more, over ${PAIN_DAYS} days, a quality or long run: swap_easy, even on green.
- pain-easy: the same pains, an easy run: do, easy.
- pain-watch: a back or trunk pain under ${PAIN_STOP}/10, a run: do.
- A head or arm pain changes no run; it lightens strength like any other (pain-strength).
- plan: do.
Every run done with a lower-limb, back or trunk pain carries the stop cue (stop past ${PAIN_CAP}/10). why: the status, the winning rules' lines, then every pain of ${PAIN_CAP}/10 or more whatever rule won. sessions[].lighter: the lightened strength session exercise by exercise (sets kept, swapped with their regression and why), the session player's.
move_to, the next free day, is advice: the session stays on its day until move_workout moves it. The next free day: within ${MOVE_WITHIN_DAYS} days, nothing planned (one workout a day: two sessions moved get two days), no illness or injury, never the day before a quality or long session; a quality or long session never the day after one either, and strength the programme's days between two (guide strength) from another strength session. An easy session is skipped, not moved. Nothing planned: rest (an easy outing at most). Sources and thresholds: src/morning/decision.ts.`

// What nutrition_today and schedule_strength do with a status period, while today is on
const NUTRITION_PERIOD = `
nutrition_today's period: the set_status period active that day (ill, injured, travel or holiday), else null; the day's type and target come from its sessions alone: when morning_check rests or swaps them (ill, injured), size the day on target.base_kcal and the sessions done (estimated: false).`
const STRENGTH_PERIOD = `
schedule_strength never places a session on a day an ill or injured status period (set_status) covers.`

const PAIN_CODES =
  'kind: vive = sharp, sourde = dull ache, brulure = burning, raideur = stiffness, tiraillement = pulling or tightness, pointe = stabbing point. when: effort = while running, descente = downhill, cote = uphill, repos = at rest, nuit = at night, reveil = on waking, escaliers = on stairs, palpation = when pressed.'

const PAINS: ReadonlyArray<Piece> = [
  within(
    ['journal', 'body'],
    `A pain is a journal note with a body: structure, the anatomy model's id: its structure's name in snake_case with _l or _r for a side and no suffix on the midline (e.g. vastus_lateralis_r, calcaneal_tendon_l, patellar_ligament_r, iliotibial_tract_l, linea_alba); an unknown id is refused with the closest ones. side: left, right or midline, the structure's own (a midline structure takes left or right too). pain: 0-10. point: [x, y, z] in metres on the model, only when clicked on it. since: YYYY-MM-DD, the day it started. ${PAIN_CODES}`
  ),
  within(
    ['journal'],
    "\nlog_note: keeps a note in the user's journal, in their words: a pain and where, how a run felt, sleep, food, alcohol, an injury's progress. It is written to its own file in data/journal/ (kept across rebuilds) and shows on the web app's home page for 14 days; the journal table holds them all for the SQL. A pain on a body structure can carry body, as the web app's body map (/body) writes it: it then shows on the map and in body_history. It returns the note as saved (its time is the key delete_note takes). journal lists the notes of the last days, newest first, the pains or the plain notes alone if asked. delete_note removes one logged by mistake, named by its time: its file goes, then its row (a pain deleted stops driving the strength programme's pain rule), and that day's notes are read back."
  ),
  within(
    ['body'],
    "\nbody_history: the pains the user pinned on the web app's 3D body map (/body) or noted in the journal with a body, over the last days days (default 30, ending today in Paris). pins, by day: the day, the structure's id and its French, English and Latin names (label: the French name with the side), tissue (muscle, tendon, ligament, bone, fascia, cartilage, bursa, fat_pad), region, side, pain 0-10, kind, when, since, the note's text, the point clicked. structures, the worst now first: per structure and side, its pains note by note in day order (series), its first and last day, latest, max and change (latest minus first: above 0 it is getting worse). Use it to triage a pain (which structure, how it evolves, what brings it on) before suggesting rest or exercises; it is not a diagnosis."
  ),
]

// G158's limits as the table holds them, each in its marker's own unit
const ALERTS = Arr.join(
  Arr.flatMap(MARKER_KEYS, (key) => {
    const { alert, unit } = MARKERS[key]
    if (alert === null) {
      return []
    }
    const limits = [
      ...(alert.low === undefined ? [] : [`≤ ${alert.low} ${unit}`]),
      ...(alert.high === undefined ? [] : [`≥ ${alert.high} ${unit}`]),
      ...(alert.timesUpper === undefined
        ? []
        : [`≥ ${alert.timesUpper} times the upper bound printed`]),
    ]
    return [`${key} ${Arr.join(limits, ' or ')}`]
  }),
  '; '
)

const BLOOD = `A blood test is one day's report (data/blood.json, not in SQL), each line as printed: name, marker (the catalogue's key below, null for an analysis outside it), value, qualifier (< or >: the value is an interval, « < 5 » is from 0 to 5), unit, low and high (the bounds the lab printed, null when not printed). The app reads it by its own rules (src/blood/analysis.ts): rely on them, never recompute them, and never diagnose: name no disease, and never call a value fine unless its range is normal and its urgency no.
Level. range, against the lab's bounds: low or high when every value the line can be is past one, normal when all are within, none without a bound or when a < or > settles nothing (« > 200 » against 0 to 300). urgent, against the values a British lab telephones a doctor for (Royal College of Pathologists, G158 v2, May 2026: ${G158}), in the marker's own unit once converted, a value on a limit counting: ${ALERTS}. low or high: urgent; no: short of them; unchecked, with why: unit (a unit the marker's table does not convert; the ways labs write one unit are one: 10*9/L, x10^9/L and 10E9/L as 10⁹/L, /100 mL as /dL, IU as UI, a u for µ), upper (AST or ALT without a printed upper bound), qualifier (a < or > across a limit).
Change: since the latest earlier test with the same line (the same marker in units that compare: both in its table, or the same unit), in percent; null with a < or >. When either report holds that line more than once (a fasting glucose and one after the meal), only the line of the same name answers, else no change is said; such lines are labelled with the name printed. verdict real past the marker's reference change value, noise within it (limit: the one of its direction, a fall seen sooner than a rise), unknown without a published variation or outside the table (the percent alone, the same unit on both). 'unit': the marker was measured before, only in a unit that does not compare. The reference change value is log-normal (https://pmc.ncbi.nlm.nih.gov/articles/PMC8340502/): k = 1.96 × √2 × √ln(1 + CVA² + CVI²), a rise past e^k − 1, a fall past 1 − e^−k; CVA (the lab's) and CVI (the body's) from EuBIVAS (Carobene 2022: ${EUBIVAS}), else the CVI of the 2014 database (${BIODATABASE}) with half of it as the CVA.
Notes: what the app's own data say can distort a value, each with its source. A strength session (the watch's or the session player's logbook) in the 7 days before the draw, on AST, ALT, LDH and CK; a run or a ride of 90 minutes or more in the 8 days before, on CK, LDH, AST and ferritin; 12 runs, rides or swims in the 28 days before, on a low haemoglobin or haematocrit (the blood diluted); an ill status period in the 7 days before or on the day, on CRP, the white cells and ferritin; a supplement taken that day with biotin, on TSH, FT3 and FT4, with creatine, on creatinine. The draw's own day is out of the session windows: blood is drawn in the morning. look: worth a look inside the lab's bounds: ferritin under 35 µg/L with those 12 outings, ferritin of 70 µg/L or less with CRP over 5 mg/L.
place: look (urgent first, then out of the bounds or without a level and with an urgency unchecked, a real change, a look note), fine (within the bounds), unranked (no level). reading: Claude's, asked on /bilans, dropped when the test changes, and those of the later days when an earlier test is added, merged or removed.
Catalogue: ${CATALOGUE}.
blood_tests: the test of a day (the latest by default; test null: none yet): day, days (every test's day), rows in that order (marker: the line as printed; label, its French name; group; level; change with since, the earlier test's day; notes; place), reading (at, summary, points, questions) or null.
log_blood_test: saves a test from a report the user gave: each line as printed (only the current result when the report prints earlier ones; a white cell count in % takes marker null), shown to the user and saved once they checked it. A second report of the same day merges into it: a same line replaced (the line of its name, when the day holds that line twice), the others kept, the readings of that day and the later ones dropped. Refused: a day to come, more than 150 lines.
delete_blood_test: removes the test of a day with its reading, drops the readings of the later days, and returns it.`

const WORKOUTS = `Every write here changes the user's real Garmin Connect account: the watch gets it at its next sync with the Garmin Connect app. Every write takes dry_run: true (the exact requests, nothing sent) and is never retried.
create_workout: a structured workout in the user's Garmin Connect library (runs with pace or heart-rate targets, warm-up, cool-down, repeat groups; strength circuits of exercises from Garmin's catalog, see find_exercises), scheduled on the given dates. Conventions: name runs with their date and plan, one workout per date (e.g. "Plan - tue 03/11 - Easy 40' + 5 strides"), and schedule each on its date; a routine (the same strength circuit every morning) is one workout scheduled on many dates. At most one scheduled workout a day: with two, the watch stops offering the run, so a date that already holds one in Garmin's calendar now (planned_workouts as last synced only when Garmin's calendar cannot be read, and the refusal says so) is refused unless allow_shared_days; a past date is always refused. A workout with the same name already in the library is refused (delete it first, or schedule the existing one), unless allow_duplicate_name.
Steps: each ends after exactly one of duration ("3:00", "45'", 180 s), distance_m, reps (strength) or lap_button: true; one target at most: pace { slow, fast } ("6'10/km", or seconds per km) or hr { low, high } (bpm). Repeat groups: { repeat: 6, steps: [...] }. dry_run: true checks everything and returns the exact requests and the steps as the watch will show them, sending nothing. It returns the workout id, its calendar entries (schedule ids) and planned_workouts read back after the write.
schedule_workout: a workout of the library (its workout_id: list_workouts, planned_workouts) on one more date of the Garmin calendar, the same day rules as create_workout. It returns the calendar entries of that day, read back.
move_workout: one calendar entry to another day (a missed or swapped session), named exactly as unschedule_workout names it (schedule_id, its workout's name, its day: from) and checked against Garmin's calendar before anything is sent; to follows create_workout's day rules. It schedules the workout on to, then removes the old entry: a failure in between leaves two entries, never none, and says which to remove. It returns moved (with new_schedule_id), planned_from and planned_to, read back.
unschedule_workout: removes one calendar entry (the workout stays in the library), named exactly: its schedule_id (planned_workouts' id), its date and its workout's name, checked against Garmin's calendar before anything is removed. One entry per call, never by pattern.
delete_workout: deletes one workout from the library, with every calendar entry that schedules it, named exactly: its workout_id and its exact name, checked against Garmin before anything is deleted. One workout per call, never by pattern. Its dry run lists the calendar entries that would go.
list_workouts: the library (scheduled or not), newest first: workout_id, name, sport, estimated minutes, created and updated. find_exercises: Garmin's catalog of strength exercises (1527, its workout editor's): every word must match the name or the keys, e.g. 'side plank', 'superman', 'calf raise'; the name is create_workout's exercise.`

const SYNC = `sync_status: whether the data is fresh: the Garmin session (logged in, as whom, until when its token runs before a refresh), the sync's last runs (when, files written, warnings, error; logged_out: Garmin refused the session, the user must log in again at /garmin on the web app), when it last succeeded, the latest activity, night and weigh-in stored, the files that could not be read; withings: the Withings scale's connection (configured, user_id, saved_at) and its last sync since the app started (last: Synced, LoggedOut: the user must connect Withings again at /garmin, Failed); strava: the app sends the watch's activities to Strava itself, in place of Garmin Connect's link, a few minutes after they reach Garmin (every 10 minutes it asks Garmin for its newest activity and syncs it): every activity started since connected_at but the types in kept_off (configured, athlete_id, saved_at, last: Sent with how many were sent, duplicates: Strava already had them, refused: Strava could not read the file; LoggedOut: the user must connect Strava again at /garmin; Failed: tried again within 10 minutes; recent: the latest ones, their result and strava_id); yazio: the food diary's session (logged_in, refused: the user must log in to Yazio again at /garmin, connected_at, saved_at) and its last sync since the app started, every 30 minutes (last: Synced with days_written, the days that changed; LoggedOut; Failed: tried again at the next one), null while the nutrition part is off and no session is saved. Check it when data looks missing or stale.
sync_now: syncs Garmin Connect and the Withings scale now rather than at the next hourly run, e.g. to read a run the user just synced from the watch to Garmin Connect. It wakes the server's own sync loops (as the web app's « Synchroniser maintenant » button on /garmin does), then waits for the Garmin sync to end, at most timeout_s (default ${SYNC_NOW_TIMEOUT_S}, at most ${SYNC_NOW_MAX_S}). A sync already running is waited for and none is started after it. It returns sync_status's answer plus sync: result (completed: the run ended, see outcome; timed_out: not ended in time, it goes on in the background, check sync_status later; logged_out: no Garmin session, or one Garmin refused, the user must log in again at /garmin on the web app), joined (a sync was already running), waited_s, outcome (ok, logged_out, account, since, files_written, warnings, error) and message, the next step in a sentence. The Withings and Yazio syncs are woken and not waited for: withings.last and yazio.last say when they last ran. Nor are the sends to Strava, woken once the Garmin sync ends: strava.last.`

export const GUIDE_TOPICS = [
  'data_model',
  'sleep',
  'nutrition',
  'supplements',
  'strength',
  'races',
  'goals',
  'progression',
  'experiments',
  'caffeine',
  'pains',
  'blood',
  'workouts',
  'morning',
  'sync',
] as const

type GuideTopic = (typeof GUIDE_TOPICS)[number]

const piecesOf = (topic: GuideTopic, on: ReadonlyArray<Feature>): ReadonlyArray<Piece> => {
  switch (topic) {
    case 'data_model': {
      return dataModelOn(on)
    }
    case 'sleep': {
      return [within(['sleep'], SLEEP)]
    }
    case 'nutrition': {
      return [
        within(['nutrition'], NUTRITION),
        ...(on.includes('today') ? [within(['nutrition'], NUTRITION_PERIOD)] : []),
      ]
    }
    case 'supplements': {
      return [within(['nutrition'], SUPPLEMENTS)]
    }
    case 'strength': {
      return [
        within(['strength'], STRENGTH),
        ...(on.includes('today') ? [within(['strength'], STRENGTH_PERIOD)] : []),
      ]
    }
    case 'races': {
      return [within(['races'], RACES)]
    }
    case 'goals': {
      return [within(['goals'], GOALS)]
    }
    case 'progression': {
      return [within(['game'], PROGRESSION), within(['game'], SEASONS)]
    }
    case 'experiments': {
      return [within(['experiments'], EXPERIMENTS)]
    }
    case 'caffeine': {
      return [within(['caffeine'], CAFFEINE)]
    }
    case 'pains': {
      return PAINS
    }
    case 'blood': {
      return [within(['blood'], BLOOD)]
    }
    case 'workouts': {
      return [always(WORKOUTS)]
    }
    case 'morning': {
      return [within(['today'], MORNING)]
    }
    case 'sync': {
      return [always(SYNC)]
    }
  }
}

interface GuideEntry {
  readonly topic: GuideTopic
  readonly text: string
}

// The topics while only the parts `on` are on, each with its text: a topic left without a piece
// is not there
export const guideOn = (on: ReadonlyArray<Feature>): ReadonlyArray<GuideEntry> =>
  Arr.flatMap(GUIDE_TOPICS, (topic) => {
    const pieces = Arr.filter(piecesOf(topic, on), shown(on))
    return pieces.length === 0
      ? []
      : [
          {
            topic,
            text: Arr.join(
              Arr.map(pieces, (piece) => piece.text),
              ''
            ),
          },
        ]
  })
