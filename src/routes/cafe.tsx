import { createFileRoute, Link } from '@tanstack/react-router'

import { api } from '#src/api/client.ts'
import type { CaffeinePage } from '#src/caffeine/caffeine.ts'
import { BEDTIME_LEFT_MG, type CaffeineDay, HALF_LIFE_H } from '#src/caffeine/kinetics.ts'
import { CafeCard } from '#src/components/caffeine.tsx'
import { LineChart, shortDay, StackedColumns } from '#src/components/charts.tsx'
import { clock, dayLabel, fmt } from '#src/components/format.ts'
import { NUTRITION, pageTitle } from '#src/components/nav.ts'
import { TabPages } from '#src/components/tab-pages.tsx'

// Caffeine: today's card, its curve in the body to bedtime, 30 days of mg and of last coffees
// against the cut-off. The mg left are estimates (caffeine/kinetics.ts); the nights compared are on
// /analyses.
export const Route = createFileRoute('/cafe')({
  loader: () => api.web.caffeine(),
  head: () => ({ meta: [{ title: pageTitle('Café') }] }),
  component: Cafe,
})

// Minutes after midnight as 13:52 (format.ts's clock counts from noon)
const atMinute = (minutes: number) => clock(minutes - 720)

const DAY_SERIES = [
  { key: 'mg', label: 'Caféine', color: 'var(--series-1)', value: (day: CaffeineDay) => day.mg },
]

function Cafe() {
  const page: CaffeinePage = Route.useLoaderData()
  const { today } = page
  const lastDays = page.days.filter((day) => day.last_min !== null)
  const late = lastDays.filter((day) => (day.last_min ?? 0) > page.cutoff_min).length
  return (
    <main className="cafe-page">
      <TabPages tab={NUTRITION} />
      <h1>Café</h1>
      <p className="sub">
        Ce que tu bois, ce qu'il en reste au coucher ({today.bedtime.clock}) et tes nuits. Les mg
        restants sont une estimation (demi-vie moyenne de {HALF_LIFE_H} h selon l'EFSA 2015, entre
        ~2 et ~10 h selon les personnes), pas une mesure.
      </p>

      <div className="grid cols-2">
        <CafeCard today={today} />
        <div className="card">
          <h2>Aujourd'hui dans le corps</h2>
          <figure>
            <figcaption className="note">
              ~{fmt(today.now_mg)} mg maintenant, ~{fmt(today.bedtime_mg)} mg au coucher (
              {today.bedtime.clock}) ; la bande : {BEDTIME_LEFT_MG} mg ou moins.
            </figcaption>
            <LineChart
              points={page.curve.map((point) => ({
                key: point.at,
                label: point.clock,
                tick: point.clock,
                value: point.mg,
                lo: 0,
                hi: BEDTIME_LEFT_MG,
              }))}
              color="var(--series-1)"
              format={(value) => `${fmt(value)} mg`}
              title="Caféine estimée"
              bandLabel={`${BEDTIME_LEFT_MG} mg ou moins`}
              height={160}
            />
          </figure>
        </div>
      </div>

      <section className="card">
        <h2>30 jours</h2>
        <figure>
          <figcaption className="note">
            {fmt(page.days.reduce((sum, day) => sum + day.mg, 0))} mg en 30 jours ; dernier café
            après le seuil ({atMinute(page.cutoff_min)}) {late} jour{late > 1 ? 's' : ''} sur{' '}
            {lastDays.length}.
          </figcaption>
          <StackedColumns
            rows={page.days}
            series={DAY_SERIES}
            x={(day) => day.day}
            label={(day) => dayLabel(day.day)}
            tick={(day) => shortDay(day.day)}
            unit="mg"
            title="Caféine par jour (mg)"
            digits={0}
            height={180}
          />
        </figure>
        <figure>
          <figcaption className="note">
            L'heure du dernier café de chaque jour ; la bande : après le seuil.
          </figcaption>
          <LineChart
            dots
            points={page.days.map((day) => ({
              key: day.day,
              label: dayLabel(day.day),
              tick: shortDay(day.day),
              value: day.last_min,
              lo: page.cutoff_min,
              hi: page.bedtime_min,
            }))}
            color="var(--series-3)"
            format={atMinute}
            title="Dernière prise"
            bandLabel={`après le seuil (${atMinute(page.cutoff_min)}–${atMinute(page.bedtime_min)})`}
            height={140}
          />
        </figure>
      </section>

      <p className="note">
        <Link to="/analyses">Caféine et sommeil</Link> : tes nuits avec et sans caféine au coucher,
        dans Analyses.
      </p>
    </main>
  )
}
