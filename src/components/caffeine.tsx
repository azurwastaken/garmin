import { Link, useRouter } from '@tanstack/react-router'
import { useState } from 'react'

import { api } from '#src/api/client.ts'
import { type CaffeineIntake, DRINK_KINDS, type DrinkKind, DRINKS } from '#src/caffeine/intake.ts'
import {
  BEDTIME_LEFT_MG,
  type BedtimeSource,
  type CaffeineToday,
  DAY_LIMIT_MG,
  DOSE_LIMIT_MG,
  HALF_LIFE_H,
  MORNING_LIGHT_MIN,
  RULE_HOURS,
  SHORT_SLEEP_EXTRA_KCAL,
  STANDARD_COFFEE_MG,
  type TodayIntake,
} from '#src/caffeine/kinetics.ts'

import { fmt, hours, plural } from './format.ts'

// Café, on /cafe a card: one tap per usual drink, any other with its mg and time, today's intakes
// (each deletable, the last tap undoable), the caffeine in the body now and at bedtime (tonight's
// from the sleep analysis, and where it comes from), the cut-off for the last coffee, and last
// night against SHORT_NIGHT_H. On the home page one line, its drinks behind "+ café". Every write
// goes through the API, then the page's data is read again.

const QUICK: ReadonlyArray<DrinkKind> = [
  'double_long',
  'espresso',
  'double_espresso',
  'filter',
  'capsule',
  'black_tea',
]

const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))

// Where the bedtime comes from, in French
const bedtimeOrigin = (source: BedtimeSource) =>
  source.kind === 'tonight' ? 'conseil sommeil de ce soir' : 'par défaut, trop peu de nuits'

// Last night against SHORT_NIGHT_H: a word before the watch syncs it, and on a short night with
// SHORT_NIGHT_INTAKES intakes today, the loop it starts and how to break it; nothing otherwise
function ShortNightNote({ today }: { readonly today: CaffeineToday }) {
  const night = today.short_night
  if (night.kind === 'unknown') {
    return <p className="note">La nuit dernière n'est pas encore synchronisée par la montre.</p>
  }
  if (night.kind === 'fine' || !night.warning) return null
  const slept = hours(night.sleep_h * 3600)
  const noMore = today.cutoff_passed
    ? `plus de café aujourd'hui (le seuil de ${today.cutoff.clock} est passé)`
    : `plus de café après ${today.cutoff.clock}`
  return (
    <>
      <p className="status wait">
        Nuit courte ({slept}) et déjà {plural(today.intakes.length, 'boisson')}
      </p>
      <p className="note">
        La caféine masque la fatigue sans la rembourser, et elle repousse l'endormissement. Le mieux
        : {noMore}, {MORNING_LIGHT_MIN.min} à {MORNING_LIGHT_MIN.max} min dehors à la lumière du
        jour dans l'heure qui suit le réveil (la lumière du matin avance l'horloge interne), et
        viser le coucher de {today.bedtime.clock} ce soir. Dormir trop peu fait manger environ{' '}
        {SHORT_SLEEP_EXTRA_KCAL} kcal de plus par jour (Al Khatib et al. 2017).
      </p>
    </>
  )
}

// A form's optional field: empty is absent
const optional = (form: FormData, name: string) => {
  const value = form.get(name)
  return typeof value === 'string' && value !== '' ? value : undefined
}

// A Café control's writes: one at a time (a double tap never logs two cups), then the page's data
// read again; the intake the last tap saved stays undoable while it is still today's
function useCafeLog(today: CaffeineToday) {
  const router = useRouter()
  const [last, setLast] = useState<CaffeineIntake | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const undo = last === null ? undefined : today.intakes.find((i) => i.time === last.time)

  const act = (write: () => Promise<unknown>) => {
    if (pending) return
    setPending(true)
    setError(null)
    void write()
      .then(() => router.invalidate())
      .catch((cause: unknown) => setError(message(cause)))
      .finally(() => setPending(false))
  }
  const log = (input: Parameters<typeof api.caffeine.log>[0]) =>
    act(() => api.caffeine.log(input).then(setLast))
  const remove = (time: string) => act(() => api.caffeine.delete({ time }))
  return { pending, error, undo, log, remove }
}

// One button per usual drink
function QuickDrinks({
  pending,
  onDrink,
}: {
  readonly pending: boolean
  readonly onDrink: (drink: DrinkKind) => void
}) {
  const quick = (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    const kind = event.submitter?.getAttribute('value')
    const drink = DRINK_KINDS.find((known) => known === kind)
    if (drink !== undefined) onDrink(drink)
  }
  return (
    <form className="cafe-quick" onSubmit={quick} aria-label="Ajouter une boisson">
      {QUICK.map((kind) => (
        <button
          key={kind}
          type="submit"
          className="secondary"
          name="kind"
          value={kind}
          disabled={pending}
        >
          {DRINKS[kind].label}
          <small>{DRINKS[kind].mg} mg</small>
        </button>
      ))}
    </form>
  )
}

function Undo({
  undo,
  pending,
  onUndo,
}: {
  readonly undo: TodayIntake | undefined
  readonly pending: boolean
  readonly onUndo: (time: string) => void
}) {
  if (undo === undefined) return null
  return (
    <p>
      <button
        type="button"
        className="secondary"
        disabled={pending}
        onClick={() => onUndo(undo.time)}
      >
        Annuler : {DRINKS[undo.kind].label} de {undo.clock}
      </button>
    </p>
  )
}

// The home page's café: the day in one line, "+ café" unfolding the usual drinks, the rest on /cafe
export function CafeLine({ today }: { readonly today: CaffeineToday }) {
  const { pending, error, undo, log, remove } = useCafeLog(today)
  const [open, setOpen] = useState(false)
  const night = today.short_night
  return (
    <div className="card cafe cafe-line">
      <div className="cafe-line-row">
        <p>
          <Link to="/cafe">Café</Link> · <strong>{fmt(today.total_mg)} mg</strong>,{' '}
          {plural(today.intakes.length, 'boisson')} ·{' '}
          {today.cutoff_passed
            ? `seuil de ${today.cutoff.clock} passé`
            : `le dernier avant ${today.cutoff.clock}`}
        </p>
        <button
          type="button"
          className="secondary cafe-add"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          + café
        </button>
      </div>
      {open ? (
        <QuickDrinks
          pending={pending}
          onDrink={(kind) => {
            log({ kind })
            setOpen(false)
          }}
        />
      ) : null}
      {today.over_day_limit ? (
        <p className="status bad">Plus de {DAY_LIMIT_MG} mg aujourd'hui</p>
      ) : null}
      {night.kind === 'short' && night.warning ? (
        <p className="status wait">
          Nuit courte ({hours(night.sleep_h * 3600)}) et déjà{' '}
          {plural(today.intakes.length, 'boisson')}
        </p>
      ) : null}
      <Undo undo={undo} pending={pending} onUndo={remove} />
      {error === null ? null : (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

// The /cafe page's card: the day's caffeine, the usual drinks, any other with its mg and time, and
// today's intakes, each deletable
export function CafeCard({ today }: { readonly today: CaffeineToday }) {
  const { pending, error, undo, log, remove } = useCafeLog(today)
  const other = (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const drink = DRINK_KINDS.find((known) => known === form.get('kind')) ?? 'custom'
    const mg = optional(form, 'mg')
    const time = optional(form, 'time')
    log({
      kind: drink,
      ...(mg === undefined ? {} : { mg: Number(mg) }),
      ...(time === undefined ? {} : { time }),
    })
  }

  return (
    <div className="card cafe">
      <h2>Café</h2>
      <p>
        <strong>{fmt(today.total_mg)} mg</strong> aujourd'hui ·{' '}
        {today.intakes.length === 1 ? '1 boisson' : `${today.intakes.length} boissons`} · limite{' '}
        {DAY_LIMIT_MG} mg / jour (EFSA)
      </p>
      <ShortNightNote today={today} />
      {today.over_day_limit ? (
        <p className="status bad">Plus de {DAY_LIMIT_MG} mg aujourd'hui</p>
      ) : null}
      {today.strong.length > 0 ? (
        <p className="status wait">
          Plus de {DOSE_LIMIT_MG} mg d'un coup ({today.strong[0]?.clock})
        </p>
      ) : null}
      <p>
        Dans le corps maintenant : ~{fmt(today.now_mg)} mg · au coucher ({today.bedtime.clock},{' '}
        {bedtimeOrigin(today.bedtime_source)}) : ~{fmt(today.bedtime_mg)} mg
      </p>
      <p className={`status ${today.cutoff_passed ? 'wait' : 'good'}`}>
        {today.cutoff_passed
          ? `Seuil passé : le dernier café était conseillé avant ${today.cutoff.clock}`
          : `Dernier café conseillé avant ${today.cutoff.clock}`}
      </p>
      <p className="note">
        Estimations (demi-vie moyenne {HALF_LIFE_H} h, EFSA 2015). Seuil affiché : un café filtre (
        {STANDARD_COFFEE_MG} mg) bu avant {today.cutoff.clock} n'en laisse que {BEDTIME_LEFT_MG} mg
        au coucher. Repère des études : {fmt(RULE_HOURS, 1)} h avant le coucher, soit{' '}
        {today.rule_cutoff.clock} (Gardiner et al. 2023).
      </p>

      <QuickDrinks pending={pending} onDrink={(kind) => log({ kind })} />
      <details className="cafe-other">
        <summary>Autre…</summary>
        <form className="stack" onSubmit={other}>
          <label>
            Boisson
            <select name="kind" defaultValue="custom">
              {DRINK_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {DRINKS[kind].label}
                  {DRINKS[kind].mg === null ? '' : ` (${DRINKS[kind].mg} mg)`}
                </option>
              ))}
            </select>
          </label>
          <label>
            Caféine en mg (vide : celle du catalogue)
            <input name="mg" type="number" inputMode="numeric" min={1} max={1000} step={1} />
          </label>
          <label>
            Heure (vide : maintenant)
            <input name="time" type="time" />
          </label>
          <button className="primary" type="submit" disabled={pending}>
            Ajouter
          </button>
        </form>
      </details>

      <Undo undo={undo} pending={pending} onUndo={remove} />
      {error === null ? null : (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {today.intakes.length === 0 ? (
        <p className="note">Rien de noté aujourd'hui.</p>
      ) : (
        <ul className="cafe-list" aria-label="Aujourd'hui">
          {today.intakes.map((intake) => (
            <li key={intake.time}>
              <span>{intake.clock}</span>
              <span>
                {DRINKS[intake.kind].label}
                {intake.note === null ? '' : ` · ${intake.note}`}
              </span>
              <span className="num">{fmt(intake.mg)} mg</span>
              <button
                type="button"
                className="secondary"
                disabled={pending}
                aria-label={`Supprimer : ${DRINKS[intake.kind].label} de ${intake.clock}`}
                onClick={() => remove(intake.time)}
              >
                Supprimer
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
