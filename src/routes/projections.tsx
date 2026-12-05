import { createFileRoute, Link } from '@tanstack/react-router'

import { api } from '#src/api/client.ts'
import { LineChart, type LinePoint, shortDay } from '#src/components/charts.tsx'
import { dayLabel, fmt, hours, longDay, sport } from '#src/components/format.ts'
import { pageTitle, VISION } from '#src/components/nav.ts'
import { TabPages } from '#src/components/tab-pages.tsx'
import { SAFE_HIGH, SAFE_LOW, type LoadPoint } from '#src/vision/load.ts'
import type { ProjectionsView, TargetRace } from '#src/vision/projections.ts'
import { FIT_WEEKS, MAX_AHEAD_WEEKS, MIN_WEEKS, type Projection } from '#src/vision/trend.ts'

// Where the last weeks lead: Garmin's predicted time for the next race's distance and the weight,
// carried to the race day with their band, and the training load where the planned sessions take
// it. Trends, not forecasts: the page says so, and how they are drawn.

export const Route = createFileRoute('/projections')({
  loader: () => api.web.projections(),
  head: () => ({ meta: [{ title: pageTitle('Projections') }] }),
  component: Projections,
})

type Trend = Extract<Projection, { kind: 'trend' }>

// "−1 min 30 / sem.", "+0,2 kg / sem.": a slope with its sign
const signed = (value: number, text: (magnitude: number) => string) =>
  `${value < 0 ? '−' : '+'}${text(Math.abs(value))} / sem.`
const minutes = (seconds: number) =>
  seconds < 60
    ? `${fmt(seconds)} s`
    : `${fmt(Math.floor(seconds / 60))} min ${String(Math.round(seconds % 60)).padStart(2, '0')}`
const kg = (value: number) => `${fmt(value, 1)} kg`

// The weeks read, then the weeks ahead, dashed, in their band: the band opens at the last week
const trendPoints = (trend: Trend, race: TargetRace | null): Array<LinePoint> => {
  const last = trend.weeks.length - 1
  return [
    ...trend.weeks.map((week, index) => ({
      key: week.day,
      label: `Semaine au ${shortDay(week.day)}`,
      tick: shortDay(week.day),
      value: week.value,
      ...(index === last ? { lo: week.value, hi: week.value } : {}),
    })),
    ...trend.ahead.map((point) => ({
      key: point.day,
      label:
        race !== null && point.day === race.date
          ? `${race.name}, ${shortDay(point.day)}`
          : shortDay(point.day),
      tick: shortDay(point.day),
      value: point.value,
      lo: point.low,
      hi: point.high,
      projected: true,
    })),
  ]
}

// Why a trend carries nowhere: no race ahead, or one too far for the weeks read
function NoTarget({ race }: { readonly race: TargetRace | null }) {
  return (
    <p className="note muted">
      {race === null
        ? 'Aucune course à venir : ajoute un objectif pour voir où la tendance mène le jour J.'
        : `${race.name} est à plus de ${MAX_AHEAD_WEEKS} semaines : trop loin pour y prolonger ${FIT_WEEKS} semaines.`}
    </p>
  )
}

function TooFew({ weeks, what }: { readonly weeks: number; readonly what: string }) {
  return (
    <p className="note muted">
      Pas encore assez de recul : {weeks} semaine{weeks > 1 ? 's' : ''} sur les {MIN_WEEKS} qu’il
      faut, avec {what}.
    </p>
  )
}

function TimeCard({
  time,
  race,
}: {
  readonly time: NonNullable<ProjectionsView['time']>
  readonly race: TargetRace | null
}) {
  const { projection, last } = time
  const target = projection.kind === 'trend' ? projection.ahead.at(-1) : undefined
  return (
    <section className="card">
      <h2>Temps prédit, {time.label}</h2>
      <p className="sub">La prédiction de Garmin, semaine par semaine · plus haut, plus rapide</p>
      <div className="facts">
        <div>
          <div className="label">Garmin aujourd’hui</div>
          <div className="value">{hours(last?.value)}</div>
          <div className="note muted">{last === null ? '' : dayLabel(last.day)}</div>
        </div>
        {target === undefined || race === null ? null : (
          <div>
            <div className="label">Le {shortDay(race.date)}, si ça continue</div>
            <div className="value">{hours(target.value)}</div>
            <div className="note muted">
              entre {hours(target.low)} et {hours(target.high)}
            </div>
          </div>
        )}
        {projection.kind === 'trend' ? (
          <div>
            <div className="label">Tendance</div>
            <div className="value">{signed(projection.slope, minutes)}</div>
            <div className="note muted">sur {projection.weeks.length} semaines</div>
          </div>
        ) : null}
        {race?.predicted_s === null || race === null ? null : (
          <div>
            <div className="label">Sur le parcours</div>
            <div className="value">{hours(race.predicted_s)}</div>
            <div className="note muted">
              <Link to="/races/$slug" params={{ slug: race.slug }}>
                prévision de la course
              </Link>
            </div>
          </div>
        )}
      </div>
      {projection.kind === 'too-few' ? (
        <TooFew weeks={projection.weeks} what="une prédiction Garmin" />
      ) : (
        <>
          <LineChart
            points={trendPoints(projection, race)}
            color="var(--series-1)"
            format={hours}
            title="Prédiction Garmin"
            projectionLabel="si la tendance continue"
            bandLabel="fourchette à 80 %"
            invert
            height={170}
          />
          {target === undefined ? <NoTarget race={race} /> : null}
        </>
      )}
    </section>
  )
}

function WeightCard({
  weight,
  race,
}: {
  readonly weight: ProjectionsView['weight']
  readonly race: TargetRace | null
}) {
  const { projection, last } = weight
  const target = projection.kind === 'trend' ? projection.ahead.at(-1) : undefined
  return (
    <section className="card">
      <h2>Poids</h2>
      <p className="sub">La médiane de tes pesées, semaine par semaine</p>
      <div className="facts">
        <div>
          <div className="label">Dernière pesée</div>
          <div className="value">{last === null ? '–' : kg(last.value)}</div>
          <div className="note muted">{last === null ? '' : dayLabel(last.day)}</div>
        </div>
        {target === undefined || race === null ? null : (
          <div>
            <div className="label">Le {shortDay(race.date)}, si ça continue</div>
            <div className="value">{kg(target.value)}</div>
            <div className="note muted">
              entre {kg(target.low)} et {kg(target.high)}
            </div>
          </div>
        )}
        {projection.kind === 'trend' ? (
          <div>
            <div className="label">Tendance</div>
            <div className="value">{signed(projection.slope, kg)}</div>
            <div className="note muted">sur {projection.weeks.length} semaines</div>
          </div>
        ) : null}
      </div>
      {projection.kind === 'too-few' ? (
        <TooFew weeks={projection.weeks} what="une pesée" />
      ) : (
        <>
          <LineChart
            points={trendPoints(projection, race)}
            color="var(--series-1)"
            format={kg}
            title="Poids"
            projectionLabel="si la tendance continue"
            bandLabel="fourchette à 80 %"
            height={170}
          />
          {target === undefined ? <NoTarget race={race} /> : null}
        </>
      )}
    </section>
  )
}

const ratio = (value: number | null | undefined) =>
  value === null || value === undefined ? '–' : fmt(value, 2)

// Where a ratio stands against the safe zone
const zoneOf = (value: number | null | undefined) => {
  if (value === null || value === undefined) return ''
  if (value < SAFE_LOW) return 'sous la zone : la charge retombe'
  if (value <= SAFE_HIGH) return 'dans la zone'
  if (value <= 1.5) return 'au-dessus de la zone'
  return 'un pic : à éviter'
}

function LoadCard({ load }: { readonly load: ProjectionsView['load'] }) {
  const { points, planned } = load
  const today = points.findLast((point) => !point.projected)
  const end = points.at(-1)
  const ahead = end?.projected === true ? end : undefined
  const line = points.map((point: LoadPoint): LinePoint => ({
    key: point.day,
    label: dayLabel(point.day),
    tick: shortDay(point.day),
    value: point.ratio,
    lo: SAFE_LOW,
    hi: SAFE_HIGH,
    projected: point.projected,
  }))
  return (
    <section className="card">
      <h2>Charge et forme</h2>
      <p className="sub">
        La charge des 7 derniers jours (aiguë) sur celle d’une semaine moyenne des 28 (chronique) ·
        entre {fmt(SAFE_LOW, 1)} et {fmt(SAFE_HIGH, 1)}, la forme se construit sans à-coup
      </p>
      {today === undefined ? (
        <p className="note muted">
          Pas encore 28 jours de séances : la charge chronique n’est pas encore connue.
        </p>
      ) : (
        <>
          <div className="facts">
            <div>
              <div className="label">Aiguë, 7 jours</div>
              <div className="value">{fmt(today.acute)}</div>
            </div>
            <div>
              <div className="label">Chronique, par semaine</div>
              <div className="value">{fmt(today.chronic)}</div>
            </div>
            <div>
              <div className="label">Ratio aujourd’hui</div>
              <div className="value">{ratio(today.ratio)}</div>
              <div className="note muted">{zoneOf(today.ratio)}</div>
            </div>
            {ahead === undefined ? null : (
              <div>
                <div className="label">Le {shortDay(ahead.day)}, avec le prévu</div>
                <div className="value">{ratio(ahead.ratio)}</div>
                <div className="note muted">{zoneOf(ahead.ratio)}</div>
              </div>
            )}
          </div>
          <LineChart
            points={line}
            color="var(--series-1)"
            format={ratio}
            title="Ratio aiguë / chronique"
            projectionLabel="avec les séances prévues"
            bandLabel={`zone ${fmt(SAFE_LOW, 1)}–${fmt(SAFE_HIGH, 1)}`}
            height={170}
          />
        </>
      )}
      {planned.length === 0 ? (
        <p className="note muted">
          Rien de prévu au calendrier Garmin dans les 4 semaines, donc pas de projection. Elle
          viendra avec les séances du plan.
        </p>
      ) : (
        <>
          <p className="note">
            Les séances prévues
            {ahead === undefined ? ', aucune estimable : pas de projection' : ''}
          </p>
          <ul className="note">
            {planned.map((session) => (
              <li key={`${session.day}-${session.name}`}>
                {dayLabel(session.day)} · {session.name}
                <span className="muted">
                  {' · '}
                  {session.load === null
                    ? `non estimée, pas de séance récente de ${session.sport === null ? 'ce sport' : sport(session.sport)}`
                    : `charge ${fmt(session.load)} estimée`}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function Projections() {
  const view = Route.useLoaderData()
  const { race } = view
  return (
    <main>
      <TabPages tab={VISION} />
      <h1>Projections</h1>
      <p className="sub">
        Où mènent les {FIT_WEEKS} dernières semaines si rien ne change
        {race === null ? '' : `, jusqu’au ${race.name} le ${longDay(race.date)}`}. Une tendance, pas
        une promesse.
      </p>

      {view.time === null ? (
        <section className="card">
          <h2>Temps prédit</h2>
          <p className="note muted">
            {race?.name} est un trail : les prédictions de Garmin, sur route, ne s’y appliquent pas.
            La prévision du parcours est sur sa{' '}
            {race === null ? (
              'page'
            ) : (
              <Link to="/races/$slug" params={{ slug: race.slug }}>
                page
              </Link>
            )}
            .
          </p>
        </section>
      ) : (
        <TimeCard time={view.time} race={race} />
      )}
      <WeightCard weight={view.weight} race={race} />
      <LoadCard load={view.load} />

      <p className="note muted">
        Méthode : la médiane de chaque semaine, puis la pente de Theil–Sen, la médiane des pentes
        entre toutes les paires de semaines, qu’une semaine à part ne fait pas pencher. La
        fourchette vient de l’intervalle à 80 % de cette pente. Le bruit d’une semaine à l’autre s’y
        ajoute. La charge d’une séance prévue est sa durée fois la charge par minute de tes séances
        récentes du même sport.
      </p>
    </main>
  )
}
