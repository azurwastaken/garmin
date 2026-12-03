import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { type ReactNode, useState } from 'react'

import { api } from '#src/api/client.ts'
import { CafeLine } from '#src/components/caffeine.tsx'
import { StackedColumns } from '#src/components/charts.tsx'
import {
  dayLabel,
  fmt,
  hours,
  hrvStatus,
  longDay,
  numericDay,
  pace,
  sport,
} from '#src/components/format.ts'
import { isOff, measureFraction, shownLimit, shownReasons } from '#src/components/gauge.ts'
import { pageTitle } from '#src/components/nav.ts'
import type { Decision, SessionDecision } from '#src/morning/decision.ts'
import type { Morning } from '#src/morning/morning.ts'
import type { StatusKind, StatusPeriod } from '#src/morning/status.ts'
import type { ListedRace } from '#src/races/races.ts'
import type { HomeDay, Period, RecentActivity, Week } from '#src/stats.ts'
import { PLACE_LABEL } from '#src/strength/dose.ts'
import { lightSearch } from '#src/strength/lighter.ts'
import { type Burn, type Light, type Measure, MEASURE_LABELS, type Verdict } from '#src/today.ts'

// The day's four questions, in order: this morning (the verdict on the night, its numbers), today
// (the plan, started from here; the energy; the caffeine in one line), the last session, this week
// against the one before, then the target races to come and the journal. The trends live on their
// own pages (Récup, Sorties, Séances), a line away. The Garmin connection: a word in the header, a
// card when it needs a hand
export const Route = createFileRoute('/')({
  loader: async () => {
    const [main, races] = await Promise.all([api.web.dashboard(), api.web.races()])
    return { ...main, races }
  },
  head: () => ({ meta: [{ title: pageTitle('Aujourd’hui') }] }),
  component: Dashboard,
})

const when = (iso: string | null) =>
  iso === null
    ? '–'
    : new Date(iso).toLocaleString('fr-FR', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Paris',
      })

function Delta({ now, before, unit }: { now: number; before: number; unit: string }) {
  const diff = Math.round((now - before) * 10) / 10
  if (diff === 0) return <div className="delta">= les 7 jours d'avant</div>
  return (
    <div className="delta">
      {diff > 0 ? '▲' : '▼'} {fmt(Math.abs(diff), 1)} {unit} vs les 7 jours d'avant
    </div>
  )
}

function Tile({
  label,
  value,
  unit,
  children,
}: {
  label: string
  value: string
  unit?: string
  children?: React.ReactNode
}) {
  return (
    <div className="card tile">
      <div className="label">{label}</div>
      <div className="value">
        {value}
        {unit ? <small>{unit}</small> : null}
      </div>
      {children}
    </div>
  )
}

// The light as words too, never as a color alone; what to do is the decision's
const LIGHTS: Record<Light, { readonly label: string; readonly status: string }> = {
  green: { label: 'Feu vert', status: 'good' },
  orange: { label: 'Facile seulement', status: 'wait' },
  red: { label: 'Repos ou très facile', status: 'bad' },
}

type Judged = Extract<Verdict, { kind: 'judged' }>

// The gauge's measures, in ring order, outer first: the legend lists them in that order
const MEASURES = [
  { key: 'hrv', label: MEASURE_LABELS.hrv, unit: 'ms', r: 66, color: 'var(--series-1)' },
  {
    key: 'resting_hr',
    label: MEASURE_LABELS.resting_hr,
    unit: 'bpm',
    r: 50,
    color: 'var(--series-3)',
  },
] as const

// Garmin's recovery when it does not hold the day back (over 12 h it is one of the reasons)
const recoveryLine = (hours: number | null) =>
  hours === null || hours > 12
    ? null
    : hours === 0
      ? 'récupération Garmin terminée'
      : `récupération Garmin : encore ${fmt(hours)} h, sous les 12 h qui retiennent`

// One measure's ring: its track, its arc and two ticks, where its normal and its limit fall
function MeasureArc({
  measure,
  r,
  color,
}: {
  readonly measure: Measure
  readonly r: number
  readonly color: string
}) {
  const length = 2 * Math.PI * r
  const fraction = measureFraction(measure)
  return (
    <g>
      <circle cx={90} cy={90} r={r} fill="none" stroke="var(--grid)" strokeWidth={8} />
      {fraction > 0 ? (
        <circle
          cx={90}
          cy={90}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={8}
          strokeDasharray={`${fraction * length} ${length}`}
          transform="rotate(-90 90 90)"
        />
      ) : null}
      {[measure.limit, measure.normal]
        .map((at) => measureFraction({ ...measure, value: at }))
        .map((tick) => (
          <line
            key={tick}
            x1={90}
            y1={90 - r - 5}
            x2={90}
            y2={90 - r - 10}
            stroke="var(--ink-2)"
            strokeWidth={2}
            transform={`rotate(${tick * 360} 90 90)`}
          />
        ))}
    </g>
  )
}

// The verdict as rings: the light's color around, each measured value's arc inside (a missing one
// draws no ring; the legend beside it carries the words and the values)
function Gauge(props: Pick<Judged, 'light' | 'hrv' | 'resting_hr'>) {
  return (
    <svg
      className={`gauge status ${LIGHTS[props.light].status}`}
      viewBox="-8 -8 196 196"
      aria-hidden="true"
    >
      <circle
        className="ring"
        cx={90}
        cy={90}
        r={84}
        fill="none"
        stroke="currentColor"
        strokeWidth={6}
      />
      {MEASURES.map((m) => {
        const measure = props[m.key]
        return measure === null ? null : (
          <MeasureArc key={m.key} measure={measure} r={m.r} color={m.color} />
        )
      })}
    </svg>
  )
}

// What to do today, the line the MCP's morning_check says too, and why
function DecisionLines({
  decision,
  before,
}: {
  decision: Decision
  before: ReadonlyArray<string>
}) {
  const why = [...before, ...decision.why]
  return (
    <>
      <p className="decision">{decision.text}</p>
      {why.length > 0 ? (
        <ul className="decision-why">
          {why.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
    </>
  )
}

const STATUS_LABEL: Record<StatusKind, string> = {
  ill: 'Malade',
  injured: 'Blessure',
  travel: 'En voyage',
  holiday: 'En vacances',
}

// The period the morning reads, in the athlete's words, and its end: « C'est fini » makes today its
// last day (today stays covered, tomorrow plans as usual); the why says its dates and what it rests
function StatusLine({ status, today }: { status: StatusPeriod; today: string }) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const end = () => {
    if (pending) return
    setPending(true)
    setError(null)
    void api.web
      .statusEnd({ from: status.from, kind: status.kind })
      .then(() => router.invalidate())
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => setPending(false))
  }
  return (
    <div className="status-period">
      <p>
        <strong>{STATUS_LABEL[status.kind]}</strong> · {status.note}
      </p>
      {status.to === today ? (
        <p className="note">Dernier jour aujourd'hui.</p>
      ) : (
        <button type="button" className="secondary" disabled={pending} onClick={end}>
          C'est fini
        </button>
      )}
      {error === null ? null : (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

// The night's light and the decision; `children`, the status line, closes the card
function VerdictCard({
  verdict,
  decision,
  children,
}: {
  verdict: Verdict
  decision: Decision
  children: ReactNode
}) {
  if (verdict.kind === 'no-night') {
    return (
      <div className="card">
        <span className="status wait">Nuit pas encore synchronisée</span>
        <DecisionLines decision={decision} before={[]} />
        <p className="note">Synchronise ta montre : la décision se fera sur ta nuit.</p>
        {children}
      </div>
    )
  }
  if (verdict.kind === 'too-few') {
    return (
      <div className="card">
        <span className="status wait">Pas assez de données</span>
        <DecisionLines decision={decision} before={[]} />
        <p className="note">
          Il faut 7 nuits sur les 28 derniers jours pour connaître ta normale : HRV{' '}
          {verdict.nights.hrv}, FC au repos {verdict.nights.resting_hr}.
        </p>
        {children}
      </div>
    )
  }
  const light = LIGHTS[verdict.light]
  const recovery = recoveryLine(verdict.recovery_h)
  return (
    <div className="card">
      <div className="row verdict">
        <Gauge light={verdict.light} hrv={verdict.hrv} resting_hr={verdict.resting_hr} />
        <div className="verdict-text">
          <span className={`status ${light.status}`}>{light.label}</span>
          <DecisionLines decision={decision} before={shownReasons(verdict)} />
          <p className="legend">
            {MEASURES.map((m) => {
              const measure = verdict[m.key]
              return (
                <span key={m.key}>
                  <i style={{ background: m.color }} />
                  {measure === null
                    ? `${m.label} –`
                    : `${m.label} ${fmt(measure.value)} ${m.unit}${isOff(measure) ? ', hors normale' : ''} (normale ${fmt(measure.normal)}, seuil ${fmt(shownLimit(measure), 1)})`}
                </span>
              )
            })}
            {recovery === null ? null : <span>{recovery}</span>}
          </p>
        </div>
      </div>
      {children}
    </div>
  )
}

// Today's strength session as the Renfo page has it: its exercises by name, the pain rule's count,
// and the player started at the gym or at home, as the morning decided it: lightened, or not today
function StrengthLine({
  strength,
  decided,
}: {
  strength: NonNullable<Morning['strength']>
  decided: SessionDecision | undefined
}) {
  const session = strength.session
  const light =
    decided?.action === 'lighten' && decided.lighter !== null
      ? lightSearch(decided.lighter.swapped.map((swap) => swap.id))
      : null
  return (
    <>
      <p className="note">{strength.exercises.join(' · ')}</p>
      {strength.flags > 0 ? (
        <p className="renfo-warn">
          Règle des 3/10 : {strength.flags} exercice{strength.flags > 1 ? 's' : ''} à régresser
        </p>
      ) : null}
      {session === null ? null : decided?.action === 'rest' ? (
        <p className="note">{decided.text}</p>
      ) : (
        <>
          {strength.place === null ? null : (
            <p className="note place">
              <strong>{PLACE_LABEL[strength.place.best]}</strong> · {strength.place.why}
            </p>
          )}
          <div className="row starts">
            {(strength.place?.best === 'home'
              ? (['maison', 'gym'] as const)
              : (['gym', 'maison'] as const)
            ).map((variant, index) => (
              <Link
                key={variant}
                className={
                  index > 0 && strength.place !== null && strength.place.best !== 'either'
                    ? 'cta quiet'
                    : 'cta'
                }
                to="/renfo/seance"
                search={{ source: 'program', id: session, variant, ...light }}
              >
                {variant === 'gym' ? '▶ À la salle' : '▶ À la maison'}
                {light === null ? '' : ', allégée'}
              </Link>
            ))}
          </div>
        </>
      )}
      <Link to="/renfo">Les charges et les régressions →</Link>
    </>
  )
}

// Today's sessions (the morning's, the same the decision reads), each workout priced (the home
// day's); the strength session with its exercises and its player
function PlanCard({
  sessions,
  planned,
  strength,
  decision,
}: {
  sessions: Morning['today']['sessions']
  planned: HomeDay['planned']
  strength: Morning['strength']
  decision: Decision
}) {
  const kcalOf = (id: number | null) => planned.find((workout) => workout.id === id)?.kcal ?? null
  // The strength session's decision (the decision reads the sessions still to do, by name)
  const decided = decision.sessions.find((one) => one.kind === 'strength')
  return (
    <div className="card">
      <h2>Au programme</h2>
      {sessions.length === 0 ? <p className="note">{decision.text}</p> : null}
      {sessions.map((session) => {
        const done = session.done ? ' · faite' : ''
        const minutes = session.minutes === null ? '' : ` · ${fmt(session.minutes)} min`
        if (session.from === 'proposal' && strength !== null) {
          return (
            <div key="proposal" className="home-plan">
              <p className="home-plan-title">
                Renfo proposé : {session.name}
                <span className="note"> · pas encore sur la montre{done}</span>
              </p>
              <StrengthLine strength={strength} decided={decided} />
            </div>
          )
        }
        if (session.kind === 'strength' && strength?.from === 'calendar') {
          return (
            <div key={session.id} className="home-plan">
              <p className="home-plan-title">
                Renfo : {session.name}
                {minutes}
                {done}
              </p>
              <StrengthLine strength={strength} decided={decided} />
            </div>
          )
        }
        const kcal = kcalOf(session.id)
        return (
          <div key={session.id} className="home-plan">
            <p className="home-plan-title">
              {session.name}
              {minutes}
              {kcal === null ? '' : ` · ~${fmt(kcal)} kcal`}
              {done}
            </p>
            {session.steps ? (
              <details>
                <summary>Les étapes</summary>
                <ul>
                  {session.steps.split('\n').map((step, index) => (
                    // A fixed list: its lines may repeat (interval, recovery, interval…)
                    <li key={index}>{step}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

const burnLine = (burn: Burn): string => {
  switch (burn.kind) {
    case 'known':
      return `~${fmt(burn.total)} kcal dépensées (repos ${fmt(burn.rest)} + séances ${fmt(burn.sessions)})`
    case 'session-unknown':
      return `~${fmt(burn.rest)} kcal au repos, plus la séance`
    case 'no-rest':
      return 'Dépense : pas encore de jour de repos mesuré'
  }
}

// The day's energy in one paragraph
function EnergyLine({ burn, protein_g, weighed }: Pick<HomeDay, 'burn' | 'protein_g' | 'weighed'>) {
  return (
    <div className="card">
      <h2>Énergie</h2>
      <p>
        {burnLine(burn)} ·{' '}
        {protein_g === null ? 'plan nutrition illisible' : `${fmt(protein_g)} g de protéines`} ·
        pesée {weighed ? 'faite' : 'pas encore faite'}
      </p>
      <Link to="/nutrition">La cible du jour et la tendance du poids →</Link>
    </div>
  )
}

function JournalCard({ notes }: { notes: HomeDay['notes'] }) {
  return (
    <section className="card">
      <h2>Journal, 14 jours</h2>
      <ul>
        {notes.map((note) => (
          <li key={note.time}>
            <strong>{dayLabel(note.day)}</strong>
            {note.where === null ? null : (
              <>
                {' · '}
                <Link to="/body">{note.where}</Link>
              </>
            )}{' '}
            : {note.text}
          </li>
        ))}
      </ul>
    </section>
  )
}

// The days from one date to another (both YYYY-MM-DD)
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000)

type Race = Extract<ListedRace, { _tag: 'Race' }>

// The target races to come, the nearest first: how far, the course, the predicted time
function RacesAhead({ races, today }: { races: ReadonlyArray<ListedRace>; today: string }) {
  const ahead = races.filter((race): race is Race => race._tag === 'Race' && race.date >= today)
  if (ahead.length === 0) return null
  return (
    <section>
      <h2>Objectifs</h2>
      <p className="sub">
        <Link to="/races">tous les objectifs →</Link>
      </p>
      <ol className="races-ahead">
        {ahead.map((race) => {
          const days = daysBetween(today, race.date)
          return (
            <li key={race.slug} className="card">
              <Link className="race-ahead" to="/races/$slug" params={{ slug: race.slug }}>
                <span className="race-ahead-count">
                  {days === 0 ? "aujourd'hui" : `J−${fmt(days)}`}
                </span>
                <span className="race-ahead-name">{race.name}</span>
                <span className="race-ahead-facts">
                  {longDay(race.date)} · {fmt(race.km, 1)} km
                  {race.d_plus >= 100 ? ` · ${fmt(race.d_plus)} m D+` : ''}
                </span>
                <span className="race-ahead-facts">
                  {race.predicted_s === null
                    ? 'pas encore de prédiction'
                    : `prédit ${hours(race.predicted_s)}`}
                  {race.planned ? ' · plan prêt' : ''}
                </span>
              </Link>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

const WEEK_SERIES = [
  { key: 'run', label: 'Course', color: 'var(--series-1)', value: (w: Week) => w.run_h },
  { key: 'bike', label: 'Vélo', color: 'var(--series-2)', value: (w: Week) => w.bike_h },
  { key: 'other', label: 'Autre', color: 'var(--series-3)', value: (w: Week) => w.other_h },
]

// The Garmin connection: a word in the header when all is well, a card when it needs a hand
function GarminLine({
  garmin,
}: {
  garmin: Awaited<ReturnType<typeof api.web.dashboard>>['garmin']
}) {
  const last = garmin.runs.find((run) => run.finished_at !== null)
  const lastOk = garmin.runs.find((run) => run.ok === true)
  const synced = garmin.syncing
    ? 'synchro en cours…'
    : `dernière synchro ${when(lastOk?.finished_at ?? null)}`
  if (!garmin.session.logged_in || last?.logged_out === true || last?.ok === false) {
    return (
      <div className="card row home-garmin">
        <span className="status bad">
          {garmin.session.logged_in
            ? last?.logged_out === true
              ? 'Session Garmin refusée'
              : 'Dernière synchro en échec'
            : 'Garmin non connecté'}
        </span>
        <span className="note">{synced}</span>
        <Link to="/garmin">Reconnecter →</Link>
      </div>
    )
  }
  return <span className="status good">Garmin connecté · {synced}</span>
}

// The last session, as one row: Séances lists them all
function LastSession({ activity }: { readonly activity: RecentActivity | undefined }) {
  return (
    <section>
      <h2>Dernière séance</h2>
      <p className="sub">
        <Link to="/activities">toutes les séances →</Link>
      </p>
      {activity === undefined ? (
        <p className="note">Pas encore de séance enregistrée.</p>
      ) : (
        <ol className="recent">
          <li>
            <Link className="recent-row" to="/activities/$id" params={{ id: String(activity.id) }}>
              <span className="recent-day">{dayLabel(activity.day)}</span>
              <span className="recent-name">
                {activity.name ?? sport(activity.sport)}
                <small>{sport(activity.sport)}</small>
              </span>
              <span className="recent-facts">
                <span>{fmt(activity.distance_km, 1)} km</span>
                <span>{activity.moving_min === null ? '–' : hours(activity.moving_min * 60)}</span>
                <span>{pace(activity.pace_s)} /km</span>
                <span>{fmt(activity.avg_hr)} bpm</span>
              </span>
            </Link>
          </li>
        </ol>
      )}
    </section>
  )
}

function Dashboard() {
  const { dashboard: d, garmin, caffeine, races } = Route.useLoaderData()
  const l7: Period = d.last7
  const p7: Period = d.previous7
  const empty = d.totals.activities === 0 && d.totals.days === 0
  const healthy =
    garmin.session.logged_in && garmin.runs.find((run) => run.finished_at !== null)?.ok !== false

  return (
    <main className="home">
      <h1>{longDay(d.today)}</h1>
      <p className="sub home-sub">
        {healthy ? <GarminLine garmin={garmin} /> : 'Ta journée, ta forme, tes objectifs.'}
      </p>
      {healthy ? null : <GarminLine garmin={garmin} />}

      {empty ? (
        <section className="card">
          <h2>Aucune donnée pour l'instant</h2>
          <p className="note">
            Connecte ton compte Garmin sur la page <Link to="/garmin">Connexion Garmin</Link> : la
            première synchro récupère les 14 derniers jours, et « Récupérer tout l'historique » le
            reste.
          </p>
        </section>
      ) : null}

      <section className="home-lead">
        <div className="home-morning">
          <h2>Ce matin</h2>
          <p className="sub">
            {d.night ? `nuit du ${longDay(d.night.day)}` : 'Pas encore de nuit enregistrée'} ·{' '}
            <Link to="/sleep">la récup sur 28 jours →</Link>
          </p>
          <VerdictCard verdict={d.morning.verdict} decision={d.morning.decision}>
            {d.morning.status === null ? null : (
              <StatusLine status={d.morning.status} today={d.today} />
            )}
          </VerdictCard>
          <div className="figures">
            <Tile label="Sommeil" value={hours(d.night?.sleep_s)}>
              <div className="delta">score {fmt(d.night?.sleep_score)}</div>
            </Tile>
            <Tile label="HRV" value={fmt(d.night?.hrv)} unit="ms">
              <div className="delta">{hrvStatus(d.night?.hrv_status)}</div>
            </Tile>
            <Tile label="FC au repos" value={fmt(d.night?.resting_hr)} unit="bpm">
              <div className="delta">Body Battery {fmt(d.night?.body_battery_wake)}</div>
            </Tile>
            <Tile label="Disponibilité" value={fmt(d.night?.readiness)} unit="/ 100">
              <div className="delta">VO2max {fmt(d.night?.vo2max)}</div>
            </Tile>
          </div>
        </div>
        <div className="home-day">
          <h2>Aujourd'hui</h2>
          <p className="sub">ce qui est prévu, ce qu'il faut manger</p>
          <PlanCard
            sessions={d.morning.today.sessions}
            planned={d.day.planned}
            strength={d.morning.strength}
            decision={d.morning.decision}
          />
          <EnergyLine burn={d.day.burn} protein_g={d.day.protein_g} weighed={d.day.weighed} />
          <CafeLine today={caffeine} />
        </div>
      </section>

      <LastSession activity={d.recent[0]} />

      <section>
        <h2>Cette semaine</h2>
        <p className="sub">
          Du{' '}
          {numericDay(
            new Date(Date.parse(`${d.today}T12:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10)
          )}{' '}
          à aujourd'hui, face aux 7 jours d'avant ·{' '}
          <Link to="/runs">les tendances des sorties →</Link>
        </p>
        <div className="figures">
          <Tile label="Séances" value={fmt(l7.activities)}>
            <Delta now={l7.activities} before={p7.activities} unit="" />
          </Tile>
          <Tile label="Distance" value={fmt(l7.distance_km, 1)} unit="km">
            <Delta now={l7.distance_km} before={p7.distance_km} unit="km" />
          </Tile>
          <Tile label="En mouvement" value={fmt(l7.moving_h, 1)} unit="h">
            <Delta now={l7.moving_h} before={p7.moving_h} unit="h" />
          </Tile>
          <Tile label="Charge" value={fmt(l7.training_load)}>
            <Delta now={l7.training_load} before={p7.training_load} unit="" />
          </Tile>
        </div>
        <div className="card home-volume">
          <h2>Volume par semaine</h2>
          <p className="sub">Heures en mouvement, 12 dernières semaines</p>
          <StackedColumns
            rows={d.weeks}
            series={WEEK_SERIES}
            x={(w) => w.week}
            unit="h"
            title="Heures en mouvement par semaine et par sport"
          />
        </div>
      </section>

      <RacesAhead races={races} today={d.today} />

      {d.day.notes.length > 0 ? <JournalCard notes={d.day.notes} /> : null}
    </main>
  )
}
