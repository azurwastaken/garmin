import { createFileRoute, Link } from '@tanstack/react-router'

import { api } from '#src/api/client.ts'
import { ANALYSIS_PERIODS, MIN_NIGHTS, TAG_BEFORE_DAYS } from '#src/api/periods.ts'
import {
  type CaffeineVsSleep,
  HIGH_MG,
  type MetricGap,
  type MetricKey,
  MIN_NIGHTS as CAFFEINE_MIN_NIGHTS,
} from '#src/caffeine/sleep.ts'
import { StackedColumns } from '#src/components/charts.tsx'
import { clock, fmt, hours, numericDay } from '#src/components/format.ts'
import { pageTitle, VISION } from '#src/components/nav.ts'
import { TabPages } from '#src/components/tab-pages.tsx'
import type {
  BedtimeBucket,
  Bucket,
  Dinner,
  Measured,
  Regularity,
  Spread,
  TaggedNight,
  Tags,
} from '#src/sleep-insights.ts'

// What the data say together, in one place: the nights against bedtime, duration, regularity, the
// day's training load, dinner, the caffeine left at bedtime and the notes. Associations, never
// causes: under 5 nights a bucket says nothing, every number carries its n.
type Period = (typeof ANALYSIS_PERIODS)[number]

export const Route = createFileRoute('/analyses')({
  // ?days= is optional: 90 by default
  validateSearch: (search: Record<string, unknown>): { days?: Period } => {
    const asked = search['days']
    const days = ANALYSIS_PERIODS.find(
      (period) => period === asked || (typeof period === 'number' && period === Number(asked))
    )
    return days === undefined || days === 90 ? {} : { days }
  },
  loaderDeps: ({ search }) => ({ days: search.days ?? 90 }),
  loader: ({ deps }) => api.web.analyses({ days: deps.days }),
  head: () => ({ meta: [{ title: pageTitle('Analyses') }] }),
  component: Analyses,
})

const PERIOD_LABEL: Record<Period, string> = { 90: '90 jours', 365: '1 an', all: 'Tout' }

// A mean ± its 95 % interval, or a dash under 5 nights
function MeasuredCell({ value }: { readonly value: Measured }) {
  if (value.kind === 'few') return <td className="num muted">–</td>
  return (
    <td className="num" style={{ whiteSpace: 'nowrap' }}>
      {fmt(value.mean, 1)} <small className="muted">± {fmt(value.ci95, 1)}</small>
    </td>
  )
}

// Each bucket's nights and recovery, a dash where there are under 5 nights
function BucketTable({
  rows,
  label,
  mark,
  head = 'Tranche',
}: {
  readonly rows: ReadonlyArray<Bucket>
  readonly label: string
  // The row to flag (the plateau), by its label
  readonly mark?: string
  // The first column's name
  readonly head?: string
}) {
  return (
    <div className="table-wrap">
      <table aria-label={label}>
        <thead>
          <tr>
            <th>{head}</th>
            <th className="num">Nuits</th>
            <th className="num">Score</th>
            <th className="num">HRV</th>
            <th className="num">FC repos</th>
            <th className="num">Body Battery</th>
            <th className="num">Disponibilité</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.label}>
              <td>
                {row.label}
                {row.label === mark ? <b> · plateau</b> : null}
              </td>
              <td className="num">
                {row.nights}
                {row.nights > 0 && row.recovery.score.kind === 'few' ? (
                  <small className="muted"> trop peu</small>
                ) : null}
              </td>
              <MeasuredCell value={row.recovery.score} />
              <MeasuredCell value={row.recovery.hrv} />
              <MeasuredCell value={row.recovery.resting_hr} />
              <MeasuredCell value={row.recovery.body_battery} />
              <MeasuredCell value={row.recovery.readiness} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// "± 42 min", or how many nights there are under 5
const spreadText = (spread: Spread) =>
  spread.kind === 'few' ? `${spread.nights} nuits, trop peu` : `± ${spread.minutes} min`

// The spreads, the weekend's shift and each evening of the week
function RegularityTiles({ regularity }: { readonly regularity: Regularity }) {
  const jetlag = regularity.social_jetlag
  return (
    <>
      <div className="grid cols-3">
        <div className="card tile">
          <div className="label">Heure d'endormissement</div>
          <div className="value">{spreadText(regularity.bed_sd)}</div>
          <div className="delta">écart type sur {regularity.bed_sd.nights} nuits</div>
        </div>
        <div className="card tile">
          <div className="label">Heure de réveil</div>
          <div className="value">{spreadText(regularity.wake_sd)}</div>
          <div className="delta">écart type sur {regularity.wake_sd.nights} nuits</div>
        </div>
        <div className="card tile">
          <div className="label">Décalage du week-end</div>
          <div className="value">
            {jetlag.kind === 'few'
              ? '–'
              : `${jetlag.minutes < 0 ? '−' : '+'}${hours(Math.abs(jetlag.minutes) * 60)}`}
          </div>
          <div className="delta">
            {jetlag.kind === 'few'
              ? `trop peu de nuits (${jetlag.weekend} vendredis et samedis, ${jetlag.weekday} autres)`
              : `milieu de nuit des vendredis et samedis (${jetlag.weekend}) contre les autres (${jetlag.weekday})`}
          </div>
        </div>
      </div>
      <div className="card" style={{ marginTop: 14 }}>
        <div className="table-wrap">
          <table aria-label="Nuits par soir de la semaine">
            <thead>
              <tr>
                <th>Nuit du</th>
                <th className="num">Nuits</th>
                <th className="num">Endormi (médiane)</th>
                <th className="num">Score</th>
              </tr>
            </thead>
            <tbody>
              {regularity.weekdays.map((row) => (
                <tr key={row.evening}>
                  <td>{row.label}</td>
                  <td className="num">{row.nights}</td>
                  <td className="num">{row.bed_min === null ? '–' : clock(row.bed_min)}</td>
                  <MeasuredCell value={row.score} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}

const TAG_LABEL = { supplements: 'compléments', alcohol: 'alcool' } as const

// A tagged night's words: the supplements begun that day, then the note
const taggedText = (tagged: TaggedNight) =>
  [
    tagged.started.length > 0 ? `début : ${tagged.started.join(', ')}` : null,
    tagged.source === 'journal' ? tagged.text : null,
  ]
    .filter((part) => part !== null)
    .join(' · ')

// The tagged notes and the supplements' first days beside their night, and the supplements' before
// and after
function TaggedNights({ tags }: { readonly tags: Tags }) {
  const since = tags.supplements
  return (
    <>
      {tags.nights.length === 0 ? (
        <p className="note muted">
          Aucune note de compléments ou d'alcool, aucun complément commencé. Dis-le à Claude (« deux
          verres de vin hier soir ») : chaque note vient ici, à côté de la nuit qui la suit.
        </p>
      ) : (
        <div className="table-wrap">
          <table aria-label="Nuits notées : journal et compléments">
            <thead>
              <tr>
                <th>Nuit du</th>
                <th>Note</th>
                <th className="num">Score</th>
                <th className="num">HRV</th>
                <th className="num">FC repos</th>
              </tr>
            </thead>
            <tbody>
              {tags.nights.map((tagged) => (
                <tr key={tagged.source === 'journal' ? tagged.time : tagged.day}>
                  <td>{numericDay(tagged.night)}</td>
                  <td>
                    <b>{tagged.tags.map((tag) => TAG_LABEL[tag]).join(', ')}</b> ·{' '}
                    {taggedText(tagged)}
                  </td>
                  <td className="num">{fmt(tagged.sleep_score)}</td>
                  <td className="num">{fmt(tagged.hrv)}</td>
                  <td className="num">{fmt(tagged.resting_hr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {since === null ? null : since.kind === 'too-few' ? (
        <p className="note">
          Compléments depuis la nuit du {numericDay(since.first_night)} : pas encore assez de nuits
          ({since.after} / {since.needed} après, {since.before} / {since.needed} avant).
        </p>
      ) : (
        <div className="table-wrap">
          <table
            aria-label={`Compléments : les nuits depuis le ${numericDay(since.first_night)} contre les ${TAG_BEFORE_DAYS} jours d'avant`}
          >
            <thead>
              <tr>
                <th>Compléments</th>
                <th className="num">Nuits</th>
                <th className="num">Score</th>
                <th className="num">HRV</th>
                <th className="num">FC repos</th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  [`${TAG_BEFORE_DAYS} jours avant`, since.before],
                  [`depuis le ${numericDay(since.first_night)}`, since.after],
                ] as const
              ).map(([label, side]) => (
                <tr key={label}>
                  <td>{label}</td>
                  <td className="num">{side.nights}</td>
                  <MeasuredCell value={side.score} />
                  <MeasuredCell value={side.hrv} />
                  <MeasuredCell value={side.resting_hr} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

// The nights by the gap from their dinner to sleep, once a dinner is logged
function DinnerGap({ dinner }: { readonly dinner: Dinner }) {
  if (dinner.nights.length === 0) {
    return (
      <p className="note muted">
        Aucun dîner noté sur la période : « J'ai dîné » (ou un mot à Claude) les met ici, chacun à
        côté de la nuit qui le suit.
      </p>
    )
  }
  return (
    <BucketTable
      rows={dinner.gap}
      label="Récupération selon le temps entre le dîner et le sommeil"
    />
  )
}

// The chart's summary for its label: each measured bucket's score and n, and the buckets with too
// few nights
const bedtimeSummary = (buckets: ReadonlyArray<BedtimeBucket>) => {
  const measured = buckets.flatMap((bucket) =>
    bucket.recovery.score.kind === 'measured'
      ? [`${bucket.label} ${fmt(bucket.recovery.score.mean, 1)} (${bucket.nights} nuits)`]
      : []
  )
  const few = buckets.filter((b) => b.nights > 0 && b.recovery.score.kind === 'few')
  return `Score de sommeil moyen selon l'heure d'endormissement : ${measured.join(', ') || `aucune tranche de ${MIN_NIGHTS} nuits`}${few.length === 0 ? '' : ` ; trop peu de nuits ${few.map((b) => b.label).join(', ')}`}`
}

const METRICS: Record<MetricKey, { readonly label: string; readonly unit: string }> = {
  sleep_score: { label: 'Score de sommeil', unit: '' },
  hrv: { label: 'HRV', unit: ' ms' },
  resting_hr: { label: 'FC au repos', unit: ' bpm' },
  deep_min: { label: 'Sommeil profond', unit: ' min' },
}

const signed = (value: number, unit: string) =>
  `${value > 0 ? '+' : value < 0 ? '−' : ''}${fmt(Math.abs(value), 1)}${unit}`

function GapRow({ gap }: { readonly gap: MetricGap }) {
  const { label, unit } = METRICS[gap.key]
  if (gap.kind === 'too-few') {
    return (
      <tr>
        <td>{label}</td>
        <td colSpan={3} className="muted">
          pas assez de nuits mesurées ({gap.high_n} et {gap.low_n} sur {CAFFEINE_MIN_NIGHTS})
        </td>
      </tr>
    )
  }
  return (
    <tr>
      <td>{label}</td>
      <td className="num">
        {fmt(gap.high.mean, 1)}
        {unit} <small className="muted">n={gap.high.n}</small>
      </td>
      <td className="num">
        {fmt(gap.low.mean, 1)}
        {unit} <small className="muted">n={gap.low.n}</small>
      </td>
      <td className="num">{signed(gap.diff, unit)}</td>
    </tr>
  )
}

function SleepComparison({ sleep }: { readonly sleep: CaffeineVsSleep }) {
  return (
    <section className="card">
      <h2>Caféine et sommeil</h2>
      <p className="sub">
        Les nuits avec plus de {HIGH_MG} mg encore dans le corps à l'endormissement (estimé au début
        de la nuit selon Garmin) contre les autres. Une association, jamais une cause. Le temps
        d'endormissement n'est pas dans les données Garmin : il n'est pas comparé.
      </p>
      {sleep.kind === 'too-few' ? (
        <p className="note">
          Pas encore assez de nuits : {sleep.high} / {sleep.needed} avec plus de {HIGH_MG} mg,{' '}
          {sleep.low} / {sleep.needed} avec {HIGH_MG} mg ou moins. Les nuits comptent à partir du
          surlendemain de ton premier café noté.
        </p>
      ) : (
        <div className="table-wrap">
          <table>
            <caption className="sr-only">
              Plus de {HIGH_MG} mg à l'endormissement est associé à :{' '}
              {sleep.metrics
                .flatMap((gap) =>
                  gap.kind === 'compared'
                    ? [`${METRICS[gap.key].label} ${signed(gap.diff, METRICS[gap.key].unit)}`]
                    : []
                )
                .join(', ')}
            </caption>
            <thead>
              <tr>
                <th>Mesure</th>
                <th className="num">
                  &gt; {HIGH_MG} mg ({sleep.high} nuits)
                </th>
                <th className="num">
                  ≤ {HIGH_MG} mg ({sleep.low} nuits)
                </th>
                <th className="num">Écart</th>
              </tr>
            </thead>
            <tbody>
              {sleep.metrics.map((gap) => (
                <GapRow key={gap.key} gap={gap} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function Analyses() {
  const { sleep: insights, caffeine } = Route.useLoaderData()
  const days = Route.useSearch().days ?? 90
  const columns = insights.bedtime.flatMap((bucket) =>
    bucket.recovery.score.kind === 'measured'
      ? [
          {
            key: bucket.label,
            label: `${bucket.label} · ${bucket.nights} nuits`,
            score: bucket.recovery.score.mean,
          },
        ]
      : []
  )
  const plateau = insights.plan.kind === 'plan' ? insights.plan.window.plateau.label : undefined
  return (
    <main>
      <TabPages tab={VISION} />
      <div className="heading">
        <div>
          <h1>Analyses</h1>
          <p className="sub">
            Sur les {insights.nights} nuits mesurées depuis le {numericDay(insights.from)} · des
            associations, jamais des causes
          </p>
        </div>
        <nav className="periods" aria-label="Période">
          {ANALYSIS_PERIODS.map((period) => (
            <Link
              key={period}
              to="/analyses"
              search={period === 90 ? {} : { days: period }}
              className={period === days ? 'on' : undefined}
              activeOptions={{ exact: true, includeSearch: true }}
              aria-current={period === days ? 'page' : undefined}
            >
              {PERIOD_LABEL[period]}
            </Link>
          ))}
        </nav>
      </div>

      <section className="card">
        <h2>Score selon l'heure d'endormissement</h2>
        <p className="sub">
          Moyenne des tranches de {MIN_NIGHTS} nuits ou plus · ± l'intervalle à 95 %
        </p>
        {columns.length === 0 ? null : (
          <StackedColumns
            rows={columns}
            series={[
              {
                key: 'score',
                label: 'Score moyen',
                color: 'var(--series-1)',
                value: (column) => column.score,
              },
            ]}
            x={(column) => column.key}
            label={(column) => column.label}
            tick={(column) => column.key}
            unit="/ 100"
            title={bedtimeSummary(insights.bedtime)}
            height={180}
          />
        )}
        <BucketTable rows={insights.bedtime} label="Récupération selon l'heure d'endormissement" />
      </section>

      <section className="card">
        <h2>Score selon la durée de sommeil</h2>
        <p className="sub">
          Le plateau : au-delà, dormir plus n'est plus associé à un meilleur score
        </p>
        <BucketTable
          rows={insights.duration}
          label="Récupération selon la durée de sommeil"
          mark={plateau}
        />
      </section>

      <section>
        <h2>Régularité</h2>
        <p className="sub">Les vendredis et samedis comptés à part</p>
        <RegularityTiles regularity={insights.regularity} />
      </section>

      <section className="card">
        <h2>Charge de la veille et nuit</h2>
        <p className="sub">
          La charge d’entraînement du jour, contre la nuit qui suit · associé à, pas causé par
        </p>
        <BucketTable
          rows={insights.load}
          label="Récupération selon la charge d’entraînement de la veille"
          head="Charge de la veille"
        />
      </section>

      <section className="card">
        <h2>Dîner et sommeil</h2>
        <p className="sub">
          Du dernier dîner noté à l'endormissement (selon Garmin) · associé à, pas causé par
        </p>
        <DinnerGap dinner={insights.dinner} />
      </section>

      <SleepComparison sleep={caffeine} />

      <section className="card">
        <h2>Nuits notées</h2>
        <p className="sub">
          Une note du jour J compte pour la nuit qui suit, finie le matin de J+1
        </p>
        <TaggedNights tags={insights.tags} />
      </section>
    </main>
  )
}
