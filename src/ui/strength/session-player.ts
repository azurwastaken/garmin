import {
  Clock,
  Effect,
  Schema,
  Stream,
  Record as Rec,
  Array as Arr,
  Number as Num,
  Option,
  String as Str,
} from 'effect'
import { Command, Component, Router, Subscription, UiSchema } from 'effect/ui'
import { Html, HtmlCommand } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import { instantOf } from '../../caffeine/intake.ts'
import { duration, fmt, fullDate, plural, unbroken } from '../../format.ts'
import { clipUrl } from '../../strength/demos.ts'
import { PLACE_LABEL } from '../../strength/dose.ts'
import { lightSearch } from '../../strength/lighter.ts'
import {
  EFFORT_LABEL,
  EFFORTS,
  EQUIPMENT_LABEL,
  setCount,
  setsSummary,
} from '../../strength/loads.ts'
import { bestRecords } from '../../strength/pr.ts'
import type { SetRecord } from '../../strength/pr.ts'
import type { Step } from '../../strength/steps.ts'
import type { RunExercise, SessionRun } from '../../strength/strength.ts'
import { Icon } from '../kit/icons.ts'
import { AppRoute } from '../routes.ts'
import { failureOf } from '../rpc.ts'

import { Demonstration } from './demo-view.ts'
import { Device } from './device.ts'
import { Note } from './gym-parts.ts'
import { MachineNote } from './machine-note.ts'
import { Move3D } from './move-3d.ts'
import { MoveVideoLink } from './move-video-link.ts'
import { Credit } from './movekit-credit.ts'
import { asRun, canReplace, isFirstReplaced, offersOf, replace } from './replace.ts'
import {
  addRest,
  advance,
  back,
  begin,
  byExercise,
  currentOf,
  edit,
  elapsedOf,
  end,
  finish,
  fresh,
  kept,
  loggedSets,
  recordAt,
  restored,
  resume,
  Run,
  secondsLeft,
  skip,
  startClock,
  tick,
  volumeOf,
} from './run.ts'
import type { RecordMark } from './run.ts'
import { SaveSession } from './save-session.ts'
import { Stepper } from './stepper.ts'
import {
  doneLabel,
  doseText,
  firstTempoSaid,
  holdWords,
  loadChanges,
  loadLabel,
  planWords,
  recordSaid,
  recordWords,
  setLabel,
  summaryWords,
  targetLabel,
  tempoWords,
  whereLabel,
} from './words.ts'

// The session player: a session step by step as a coach app runs it. Each set shows its target
// and the load to put on; the reps, the load and how it felt are typed in one tap each; the rest
// counts down, the next step under it; timed holds and drills count down too, three beeps before
// the end. The load moves set by set with how the last one went (loads.ts's nextSetKg). The run
// survives a reload (this browser's storage) and keeps the screen on; at the end the session goes
// to the logbook (data/strength/log/). A machine taken, the sets left of its exercise are done with
// another (replace.ts): all of it reads the session as this run does it.
//
// The run is a state machine without I/O (run.ts). Every move that needs the time takes it from
// the clock through a command, and a subscription ticks while a step or a rest is under way, so
// `update` never reads a clock and a test moves the time itself.

// Why the lighter version regresses an exercise (lighter.ts), in French
const SWAP_WHY = { eccentric: 'excentrique', plyometric: 'pliométrie', pain: 'douleur' } as const

// What this browser keeps: the run under way, and the sound when it is cut
const STORE = 'garmin.renfo.player'
const SOUND = 'garmin.renfo.sound'

// The taps that need the time: `update` asks the clock, then moves the run
const TimedTap = Schema.Literals([
  'start',
  'startClock',
  'finishNow',
  'done',
  'addRest',
  'skipRest',
  'end',
  'save',
])

const SessionPlayerMessage = UiSchema.TaggedEnum({
  CompletedRestorePlayer: {
    stored: Schema.NullOr(Schema.String),
    sound: Schema.Boolean,
    now: Schema.Finite,
  },
  CompletedReadClock: { tap: TimedTap, now: Schema.Finite },
  Ticked: { now: Schema.Finite },
  ClickedStart: {},
  ClickedStartClock: {},
  ClickedFinishNow: {},
  ClickedDone: {},
  ClickedSkip: {},
  ClickedBack: {},
  ClickedAddRest: {},
  ClickedSkipRest: {},
  ClickedEnd: {},
  ClickedResume: {},
  ClickedRestart: {},
  CompletedConfirmRestart: { confirmed: Schema.Boolean },
  Leaving: { attempt: Router.Attempt },
  CompletedConfirmLeave: { attempt: Router.Attempt, confirmed: Schema.Boolean },
  ClickedSound: {},
  UpdatedKg: { kg: Schema.NullOr(Schema.Finite) },
  UpdatedReps: { reps: Schema.NullOr(Schema.Finite) },
  ClickedEffort: { effort: Schema.Literals(EFFORTS) },
  UpdatedNote: { note: Schema.String },
  ClickedReplace: {},
  ClickedKeep: {},
  ChoseReplacement: { id: Schema.String },
  ClickedSave: {},
  SucceededSaveSession: {},
  FailedSaveSession: { reason: Schema.String },
})

// --- What the player asks of the browser and of the server

// The run this browser kept and its sound switch, read once the page is live
const RestorePlayer = Command.make(
  'RestorePlayer',
  {},
  Effect.fnUntraced(function* () {
    const device = yield* Device
    return SessionPlayerMessage.CompletedRestorePlayer({
      stored: yield* device.read(STORE),
      sound: (yield* device.read(SOUND)) !== 'off',
      now: yield* Clock.currentTimeMillis,
    })
  })
)

const ReadClock = Command.make('ReadClock', { args: { tap: TimedTap } }, ({ tap }) =>
  Effect.map(Clock.currentTimeMillis, (now) =>
    SessionPlayerMessage.CompletedReadClock({ tap, now })
  )
)

const KeepRun = Command.make(
  'KeepRun',
  { args: { value: Schema.NullOr(Schema.String) } },
  Effect.fnUntraced(function* ({ value }) {
    const device = yield* Device
    yield* device.write(STORE, value)
    return Component.noop
  })
)

const KeepSound = Command.make(
  'KeepSound',
  { args: { on: Schema.Boolean } },
  Effect.fnUntraced(function* ({ on }) {
    const device = yield* Device
    yield* device.write(SOUND, on ? null : 'off')
    return Component.noop
  })
)

// Within the tap that starts the session: a browser plays no sound before one
const UnlockSound = Command.make(
  'UnlockSound',
  {},
  Effect.fnUntraced(function* () {
    const device = yield* Device
    yield* device.unlockSound
    return Component.noop
  })
)

// A clock's beep (when the sound is on) and, at its end, the vibration
const Signal = Command.make(
  'Signal',
  {
    args: {
      beep: Schema.NullOr(Schema.Struct({ frequency: Schema.Finite, ms: Schema.Finite })),
      buzz: Schema.NullOr(Schema.Array(Schema.Finite)),
    },
  },
  Effect.fnUntraced(function* ({ beep, buzz }) {
    const device = yield* Device
    if (beep !== null) {
      yield* device.beep(beep.frequency, beep.ms)
    }
    if (buzz !== null) {
      yield* device.buzz(buzz)
    }
    return Component.noop
  })
)

const ConfirmRestart = Command.make(
  'ConfirmRestart',
  {},
  Effect.fnUntraced(function* () {
    const device = yield* Device
    return SessionPlayerMessage.CompletedConfirmRestart({
      confirmed: yield* device.confirm('Effacer cette séance et recommencer ?'),
    })
  })
)

// A run under way is kept in this browser: leaving loses nothing, it is asked once all the same,
// a tap on the tab bar at the gym is not a choice to stop
const ConfirmLeave = Command.make(
  'ConfirmLeave',
  { args: { attempt: Router.Attempt } },
  Effect.fnUntraced(function* ({ attempt }) {
    const device = yield* Device
    return SessionPlayerMessage.CompletedConfirmLeave({
      attempt,
      confirmed: yield* device.confirm(
        'Quitter la séance ? Tu la reprendras ici où tu l’as laissée.'
      ),
    })
  })
)

// A clock that ticks four times a second
const ticks = Stream.tick('250 millis').pipe(
  Stream.mapEffect(() => Clock.currentTimeMillis),
  Stream.map((now) => SessionPlayerMessage.Ticked({ now }))
)

// The screen kept on
const awake = Stream.unwrap(
  Effect.gen(function* () {
    return (yield* Device).awake
  })
)

const Def = Html.component({
  name: 'SessionPlayer',
  props: Schema.Struct({ session: Json<SessionRun>() }),
  model: Schema.Struct({
    run: Run,
    // What this browser kept is read: until then nothing is written over it
    restored: Schema.Boolean,
    sound: Schema.Boolean,
    saving: Schema.Literals(['idle', 'saving', 'saved', 'failed']),
    error: Schema.NullOr(Schema.String),
    // The clock as of the last tick or tap (epoch ms)
    now: Schema.Finite,
    // The last beep sounded: each sounds once
    sounded: Schema.String,
    // Leaving a run under way was agreed to: asked once, then the way is free
    left: Schema.Boolean,
    // The session as it was first saved: read again since, its bests may count its own sets
    asSaved: Schema.NullOr(Json<SessionRun>()),
    // The step whose other exercises are shown, by its key: any move of the run leaves them
    choosing: Schema.NullOr(Schema.String),
  }),
  message: SessionPlayerMessage,
  // The storage is what brings a run back, on Back as on a reload
  restore: false,
})

type Model = typeof Def.model.Type

// The session as this run does it
const sessionOf = (props: { readonly session: SessionRun }, { asSaved, run }: Model) =>
  asRun(asSaved ?? props.session, run)

// Where the focus goes when what the set is done with changes: the list's title, back to what opened
// it, or the name of the exercise chosen
const SwapTitle = Html.ref('SwapTitle', 'h1')
const Swap = Html.ref('Swap', 'button')
const Name = Html.ref('Name', 'h1')
const silent = () => Component.noop
const focusSwapTitle = HtmlCommand.focus(SwapTitle, silent)
const focusSwap = HtmlCommand.focus(Swap, silent)
const focusName = HtmlCommand.focus(Name, silent)

// --- The view

const startedMs = (run: Run) => (run.started === null ? null : Date.parse(run.started))

// A clock as a ring that empties: the seconds left in the middle, the share left as the arc
const Ring = <M>(h: Html.H<M>, left: number, total: number, label: string) => {
  const share = total <= 0 ? 0 : Num.clamp(left / total, { minimum: 0, maximum: 1 })
  return h.div.class('player-ring').children(
    h.svg.attrs({ viewBox: '0 0 200 200', 'aria-hidden': 'true' }).children(
      h.circle.class('player-ring-track').attrs({ cx: '100', cy: '100', r: String(RING_R) }),
      h.circle.class('player-ring-arc').attrs({
        cx: '100',
        cy: '100',
        r: String(RING_R),
        'stroke-dasharray': String(RING_C),
        'stroke-dashoffset': String(Num.round(RING_C * (1 - share), 1)),
      })
    ),
    h.p
      .class('player-clock')
      .attrs({ 'aria-live': 'off', role: 'timer', 'aria-label': label })
      .children(duration(left))
  )
}
const RING_R = 92
const RING_C = Num.round(2 * Math.PI * RING_R, 1)

// The other place's version, lightened alike: the same exercises regressed
const OtherVersion = Def.fragment((h, session: SessionRun) =>
  session.variant === null
    ? null
    : h.a
        .class('player-switch')
        .attr(
          'href',
          AppRoute.StrengthSession.href({
            search: {
              source: 'program',
              id: session.session,
              variant: session.variant === 'gym' ? 'maison' : 'gym',
              ...(session.light === null ? {} : lightSearch(session.light)),
            },
          })
        )
        .children(session.variant === 'gym' ? 'Version maison' : 'Version salle')
)

const Overview = Def.fragment((h, session: SessionRun) => {
  const exercises = Rec.values(session.exercises)
  const drills = Arr.filter(session.steps, (step) => !step.logged).length
  const tempo = firstTempoSaid(Arr.map(session.steps, (step) => step.tempo))
  return h.div.class('player player-overview').children(
    h.p.class('kicker').children(session.subtitle),
    h.h1.class('as-is').children(session.title),
    h.p.class('lead').children(planWords(exercises.length, drills, session.minutes)),
    session.place !== null &&
      h.p
        .class('note', 'place')
        .children(h.strong(`${PLACE_LABEL[session.place.best]}.`), ` ${session.place.why}`),
    session.place !== null && OtherVersion(h, session),
    session.note !== null && h.p.class('note').children(session.note),
    tempo !== null && h.p.class('note').children(tempo),
    // The one action of the screen, at the thumb
    h.div.class('player-actions').children(
      h.button
        .attr('type', 'button')
        .class('primary', 'player-start')
        .on('click', SessionPlayerMessage.ClickedStart())
        .children(Icon(h, 'play', 20), 'Commencer')
    ),
    exercises.length > 0 &&
      h.ol.class('player-plan').children(
        Arr.map(exercises, (exercise) => {
          const first = Option.getOrUndefined(
            Arr.findFirst(session.steps, (step) => step.logged && step.exercise === exercise.id)
          )
          const { key, move } = exercise.demo
          return h.li.key(exercise.id).children(
            h.div.class('still').children(
              key === null
                ? move !== null &&
                    Move3D(h, {
                      key: exercise.id,
                      props: { id: move, label: exercise.name, still: true },
                    })
                : h.img.attrs({ src: clipUrl(key, 0, 'jpg'), alt: '', loading: 'lazy' })
            ),
            h.div
              .class('player-plan-main')
              .children(
                h.strong(exercise.name),
                h.span
                  .class('note')
                  .children(
                    first !== undefined && doseText(first, exercise),
                    exercise.advice.step_kg !== null && [
                      ' · ',
                      h.b(
                        exercise.advice.kg === null
                          ? `à tester (${EQUIPMENT_LABEL[exercise.advice.equipment]})`
                          : loadLabel(exercise, exercise.advice.kg)
                      ),
                    ]
                  ),
                exercise.swap === null
                  ? exercise.flag !== null &&
                      h.span
                        .class('renfo-soft')
                        .children(
                          Icon(h, 'bandage', 16),
                          `Version douce. ${exercise.flag.regression}`
                        )
                  : h.span
                      .class('renfo-soft')
                      .children(
                        Icon(h, 'bandage', 16),
                        `En version douce. ${exercise.swap.regression}`
                      ),
                exercise.advice.step_kg !== null &&
                  h.span.class('note', 'muted').children(unbroken(exercise.advice.why))
              )
          )
        })
      )
  )
})

// The session's records at its end, a row an exercise
const EndRecords = <M>(
  h: Html.H<M>,
  records: ReadonlyArray<{ readonly exercise: RunExercise; readonly record: SetRecord }>
) =>
  h.section.class('record-final').children(
    h.h2(plural(records.length, 'record')),
    Arr.map(records, ({ exercise, record }) => {
      const { what, value, before } = recordWords(record, exercise)
      return h.div
        .key(exercise.id)
        .class('record-row')
        .children(
          h.div(
            h.strong(exercise.name),
            h.span.class('record-before').children(`${what} · ${before}`)
          ),
          h.b(value)
        )
    })
  )

const Summary = Def.fragment((h, model: Model) => {
  const session = sessionOf(h.props, model)
  const { run } = model
  const logged = loggedSets(session, run.entries)
  const sets = setCount(logged)
  const volume = volumeOf(logged)
  const started = startedMs(run)
  const changes = loadChanges(logged, session.exercises)
  const records = bestRecords(logged, session.exercises)
  // Said once: the load of an exercise among the records is not « Plus lourd » too
  const told = Arr.map(records, ({ exercise }) => exercise.name)
  return h.div.class('player player-summary').children(
    h.p.class('kicker').children('Terminé'),
    h.h1.class('as-is').children(session.title),
    h.p.class('lead').children(summaryWords(sets, changes, told)),
    h.dl
      .class('facts player-totals')
      .children(
        h.div(
          h.dt.class('label').children('Durée'),
          h.dd
            .class('value')
            .children(started === null ? '–' : duration(Math.max(0, model.now - started) / 1000))
        ),
        h.div(h.dt.class('label').children('Séries'), h.dd.class('value').children(fmt(sets))),
        volume > 0 &&
          h.div(
            h.dt.class('label').children('Volume'),
            h.dd.class('value').children(fmt(volume), h.small('kg'))
          )
      ),
    logged.length > 0 &&
      h.ul.class('lines player-done').children(
        // A fixed list: an exercise may come back in a circuit
        Arr.map(byExercise(logged), (exercise, index) =>
          h.li
            .key(String(index))
            .children(
              h.span
                .class('line-main')
                .children(exercise.name, h.small(setsSummary(exercise.sets))),
              changes.heavier.includes(exercise.name) &&
                !told.includes(exercise.name) &&
                h.span.class('tag').children('Plus lourd')
            )
        )
      ),
    records.length > 0 && EndRecords(h, records),
    model.saving !== 'saved' &&
      h.label(
        'Une note (comment c’était, une gêne…)',
        h.textarea
          .attrs({ maxlength: '500', rows: '3' })
          .value(run.note)
          .on('input', ({ value }) => SessionPlayerMessage.UpdatedNote({ note: value }))
      ),
    model.error !== null && h.p.class('error').children(model.error),
    model.saving === 'saved'
      ? [
          h.p
            .class('status', 'good')
            .attr('role', 'status')
            .children('Séance enregistrée dans le carnet.'),
          h.a.class('cta').attr('href', AppRoute.Strength.href()).children('Retour au renfo'),
        ]
      : [
          // The one action of the screen, at the thumb
          h.div.class('player-actions').children(
            h.button
              .attr('type', 'button')
              .class('primary')
              .disabled(model.saving === 'saving' || logged.length === 0)
              .on('click', SessionPlayerMessage.ClickedSave())
              .children('Enregistrer la séance')
          ),
          h.div.class('row player-after').children(
            // Not while a save is on its way: its answer erases what this browser keeps
            h.button
              .attr('type', 'button')
              .class('secondary')
              .disabled(model.saving === 'saving')
              .on('click', SessionPlayerMessage.ClickedResume())
              .children('Revenir à la séance'),
            h.button
              .attr('type', 'button')
              .class('link')
              .disabled(model.saving === 'saving')
              .on('click', SessionPlayerMessage.ClickedRestart())
              .children('Abandonner')
          ),
        ]
  )
})

// What the set just done beat, under the rest that follows it
const RestRecord = <M>(h: Html.H<M>, { step, exercise, set, record }: RecordMark) => {
  const { what, value, before } = recordWords(record, exercise)
  return h.div
    .class('record-last')
    .children(
      h.div
        .class('record-row')
        .children(
          h.span(Icon(h, 'check', 16), doneLabel(step, set)),
          h.span.class('record-sign').children(Icon(h, 'trophy', 16), 'Record')
        ),
      h.span.class('record-before').children(`${what} · `, h.strong(value), ` · ${before}`)
    )
}

// How a step's exercise is done: its film's page when nothing of the app's shows it
const Shown = <M>(
  h: Html.H<M>,
  { step, exercise }: { readonly step: Step; readonly exercise: RunExercise | undefined },
  compact = false
) => {
  const url = exercise?.video ?? null
  return url === null
    ? Demonstration(h, { demo: exercise?.demo ?? step.demo, name: step.name, compact })
    : MoveVideoLink(h, { url, name: step.name })
}

const Rest = Def.fragment((h, model: Model, mark: RecordMark | null) => {
  const session = sessionOf(h.props, model)
  const { run } = model
  const step = session.steps[run.index]
  const next = session.steps[run.index + 1]
  const nextExercise = next === undefined ? undefined : session.exercises[next.exercise]
  const left = secondsLeft(session, run, model.now)
  return h.div.class('player-pause').children(
    h.div
      .class('player-breath')
      .children(
        h.h1.class('player-block').children('Repos'),
        Ring(h, left, Math.max(step?.rest_s ?? 0, left), 'Repos restant'),
        h.button
          .attr('type', 'button')
          .class('secondary', 'small', 'player-more-rest')
          .on('click', SessionPlayerMessage.ClickedAddRest())
          .children('+15 s'),
        mark !== null && RestRecord(h, mark)
      ),
    next !== undefined &&
      h.section
        .class('player-next')
        .children(
          h.h2.class('player-block').children('À suivre'),
          h.p.class('player-next-name').children(next.name),
          h.p
            .class('note')
            .children(
              unbroken(
                `${setLabel(next)} · ${targetLabel(next, nextExercise)}${
                  next.logged && nextExercise !== undefined && nextExercise.advice.step_kg !== null
                    ? ` · ${loadLabel(nextExercise, run.kg[next.exercise] ?? null)}`
                    : ''
                }`
              )
            ),
          Shown(h, { step: next, exercise: nextExercise }, true)
        ),
    // The one action of the screen, at the thumb
    h.div.class('player-actions').children(
      h.button
        .attr('type', 'button')
        .class('primary')
        .on('click', SessionPlayerMessage.ClickedSkipRest())
        .children(Icon(h, 'skip-forward', 20), 'Passer le repos')
    )
  )
})

// What a set holds folded: why its load (`loaded`, a set with one to put on), easier, harder, the
// muscles. What stands in for an exercise has no easier version, and is MoveKit's to credit
const More = <M>(h: Html.H<M>, exercise: RunExercise, loaded: boolean) => {
  const isStandIn = exercise.regression === null
  const [withLoad, without] = isStandIn
    ? ['La charge, les muscles', 'Les muscles']
    : ['La charge, plus facile, plus dur', 'Plus facile, plus dur, muscles']
  return h.details
    .class('player-more')
    .children(
      h.summary(loaded ? withLoad : without),
      loaded && h.p.class('note').children(h.strong('La charge.'), ` ${exercise.advice.why}`),
      !isStandIn && h.p.class('note').children(h.strong('Plus facile.'), ` ${exercise.regression}`),
      exercise.harder !== null &&
        h.p.class('note').children(h.strong('Plus dur.'), ` ${exercise.harder}`),
      h.p.class('note').children(h.strong('Muscles.'), ` ${exercise.muscles}`),
      isStandIn && Credit(h)
    )
}

// Why the exercise is not done as prescribed: the morning's lighter version, else the pain rule
const SwapWarning = <M>(h: Html.H<M>, exercise: RunExercise) => {
  if (exercise.swap !== null) {
    return h.p
      .class('renfo-soft')
      .children(
        Icon(h, 'bandage', 16),
        `Version allégée (${SWAP_WHY[exercise.swap.why]}). ${exercise.swap.regression}`
      )
  }
  const { flag } = exercise
  if (flag === null) {
    return null
  }
  // The worst first (painFlags)
  const [worst] = flag.structures
  const noted = worst === undefined ? '' : `, tu as noté une douleur à ${worst.pain} sur 10`
  return h.p
    .class('renfo-soft')
    .children(
      Icon(h, 'bandage', 16),
      `Version douce${noted}. ${flag.regression} Pendant l’exercice, arrête-toi si la douleur dépasse ${flag.threshold} sur 10.`
    )
}

// The last time a load was put on, when too long ago to start from it (loads.ts)
const oldOf = ({ advice }: RunExercise) =>
  advice.step_kg !== null && advice.last?.old === true ? advice.last : null

// Its day, then how to choose a load again
const OldLoad = <M>(h: Html.H<M>, exercise: RunExercise) => {
  const old = oldOf(exercise)
  return (
    old !== null &&
    h.div
      .class('player-old')
      .children(
        h.p
          .class('kicker')
          .children(Icon(h, 'history', 16), `Dernière fois · ${fullDate(old.day)}`),
        h.p.class('dose-text').children(unbroken(exercise.advice.why))
      )
  )
}

const REPLACED = 'Remplacé pour cette séance.'

// At the gym what is missing is the machine
const SWAP = {
  gym: { ask: 'Machine prise ?', choose: 'Remplacer cet exercice' },
  maison: { ask: 'Remplacer l’exercice', choose: 'Choisis un autre exercice' },
} as const
const swapWords = ({ variant }: SessionRun) => SWAP[variant ?? 'maison']

// What the set can be done with instead, in its place: the exercises for the same muscles with what
// there is
const SwapList = Def.fragment((h, model: Model, asked: string) => {
  const session = sessionOf(h.props, model)
  const { groups, offers, spared } = offersOf(session, model.run)
  const { ask, choose } = swapWords(session)
  return h.div.class('player-swap').children(
    h.h1.ref(SwapTitle).class('player-name').attr('tabindex', '-1').children(ask),
    h.p.class('lead').children(asked),
    h.section.class('card', 'gym-card').children(
      groups.length > 0 &&
        h.p
          .class('kicker')
          .children(
            Icon(h, 'dumbbell', 16),
            h.span(
              `${Arr.join(groups, ', ')} · ${groups.length > 1 ? 'Mêmes groupes musculaires' : 'Même groupe musculaire'}`
            )
          ),
      h.h2(choose),
      h.p.class('dose-text').children('Le changement vaut pour cette séance uniquement.'),
      offers.length > 0
        ? h.ul.class('choices').children(
            Arr.map(offers, ({ id, name, needs }) =>
              h.li.key(id).children(
                h.button
                  .attr('type', 'button')
                  .on('click', SessionPlayerMessage.ChoseReplacement({ id }))
                  .children(h.span(name, ' ', h.small(needs)), Icon(h, 'arrow-left-right', 18))
              )
            )
          )
        : Note(
            h,
            'info',
            spared
              ? 'Les autres exercices chargent une zone douloureuse.'
              : 'Aucun autre exercice compatible avec ton matériel.'
          ),
      h.button
        .attr('type', 'button')
        .class('game-link')
        .on('click', SessionPlayerMessage.ClickedKeep())
        .children(Icon(h, 'chevron-left', 18), 'Garder cet exercice')
    )
  )
})

type Current = NonNullable<ReturnType<typeof currentOf>>

// What a set was: its load, its repetitions, how it felt
const Inputs = Def.fragment(
  (h, { advice }: RunExercise, { step, entry }: Pick<Current, 'entry' | 'step'>) =>
    h.div.class('player-inputs').children(
      advice.step_kg !== null &&
        Stepper(h, {
          label: `Charge${advice.per_hand ? ' par main' : ''} (${EQUIPMENT_LABEL[advice.equipment]})`,
          value: entry.kg,
          step: advice.step_kg,
          unit: 'kg',
          onChange: (kg) => SessionPlayerMessage.UpdatedKg({ kg }),
          big: true,
        }),
      step.reps !== null &&
        Stepper(h, {
          label: 'Répétitions faites',
          value: entry.reps,
          step: 1,
          unit: 'reps',
          onChange: (reps) => SessionPlayerMessage.UpdatedReps({ reps }),
          big: true,
        }),
      h.div
        .class('player-effort')
        .attrs({ role: 'group', 'aria-label': 'Ressenti de la série' })
        .children(
          Arr.map(EFFORTS, (effort) =>
            h.button
              .key(effort)
              .attrs({ type: 'button', 'aria-pressed': `${entry.effort === effort}` })
              .on('click', SessionPlayerMessage.ClickedEffort({ effort }))
              .children(EFFORT_LABEL[effort])
          )
        )
    )
)

const Work = Def.fragment((h, model: Model, current: Current) => {
  const session = sessionOf(h.props, model)
  const { run } = model
  const { step, exercise, timed, target, entry } = current
  // For the machine's settings, as read last: they may be written while a run goes on
  const latest = asRun(h.props.session, run).exercises[step.exercise]
  const running = run.clockFrom !== null
  const left = running ? secondsLeft(session, run, model.now) : target
  // The tempo in words where it is done, its figures there when no words say them
  const said = tempoWords(step.tempo)
  // A hold: its clock started by a tap, then stopped early if need be
  const clock = running
    ? h.button
        .attr('type', 'button')
        .class('secondary', 'player-main')
        .on('click', SessionPlayerMessage.ClickedFinishNow())
        .children('Terminer')
    : h.button
        .attr('type', 'button')
        .class('primary', 'player-main')
        .on('click', SessionPlayerMessage.ClickedStartClock())
        .children(Icon(h, 'play', 20), `Démarrer ${holdWords(target)}`)
  return h.div.class('player-set').children(
    Shown(h, current),
    h.div.class('player-figures').children(
      h.p.class('player-block').children(setLabel(step)),
      h.h1.ref(Name).class('player-name', 'as-is').attr('tabindex', '-1').children(step.name),
      h.p.class('player-target').children(targetLabel(step, exercise, { tempo: said === null })),
      said !== null && h.p.class('note player-tempo').children(Str.capitalize(said)),
      exercise !== undefined && SwapWarning(h, exercise),
      step.stands_for !== undefined &&
        h.p.class('status').children(Icon(h, 'circle-check', 17), REPLACED),
      step.logged && exercise !== undefined && OldLoad(h, exercise),
      canReplace(session, run) &&
        h.button
          .ref(Swap)
          .attr('type', 'button')
          .class('game-link')
          .on('click', SessionPlayerMessage.ClickedReplace())
          .children(Icon(h, 'arrow-left-right', 18), swapWords(session).ask),
      timed && Ring(h, left, target, 'Temps restant'),
      step.logged && exercise !== undefined && Inputs(h, exercise, { step, entry })
    ),
    h.div
      .class('player-help')
      .children(
        h.p.class('note', 'player-cue').children(step.cue),
        step.logged &&
          exercise !== undefined && [
            exercise.advice.last?.old === false &&
              h.p
                .class('note', 'muted')
                .children(`Dernière fois : ${exercise.advice.last.summary}`),
            exercise.advice.step_kg !== null &&
              exercise.advice.equipment === 'machine' &&
              MachineNote(h, { key: exercise.id, props: { exercise: latest ?? exercise } }),
          ],
        exercise !== undefined &&
          More(
            h,
            exercise,
            step.logged && exercise.advice.step_kg !== null && oldOf(exercise) === null
          )
      ),
    // The one action of the screen, at the thumb
    h.div.class('player-actions').children(
      run.index > 0 &&
        h.button
          .attrs({ type: 'button', 'aria-label': 'Précédent' })
          .class('icon-button', 'player-back')
          .on('click', SessionPlayerMessage.ClickedBack())
          .children(Icon(h, 'chevron-left', 24)),
      h.button
        .attr('type', 'button')
        .class('secondary')
        .on('click', SessionPlayerMessage.ClickedSkip())
        .children('Passer'),
      timed
        ? clock
        : h.button
            .attr('type', 'button')
            .class('primary', 'player-main')
            .on('click', SessionPlayerMessage.ClickedDone())
            .children(Icon(h, 'check', 20), step.logged ? 'Série faite' : 'Fait')
    )
  )
})

// Where the run is: a rest, what the set can be done with instead once asked for, else the set
const Now = Def.fragment(
  (
    h,
    model: Model,
    at: {
      readonly session: SessionRun
      readonly current: Current
      readonly mark: RecordMark | null
    }
  ) => {
    const { step } = at.current
    if (model.run.phase === 'rest') {
      return Rest(h, model, at.mark)
    }
    return model.choosing === step.key && canReplace(at.session, model.run)
      ? SwapList(h, model, step.name)
      : Work(h, model, at.current)
  }
)

// What comes into the line a screen reader says: a record, else an exercise replaced
const saidOf = (session: SessionRun, step: Step, mark: RecordMark | null) => {
  if (mark !== null) {
    return recordSaid(mark.step, mark.exercise, mark.record)
  }
  return isFirstReplaced(session, step) ? REPLACED : ''
}

const SessionPlayerNoDeps = Def.make({
  init: ($) =>
    $.set({
      run: fresh($.props.session),
      restored: false,
      sound: true,
      saving: 'idle',
      error: null,
      now: 0,
      sounded: '',
      left: false,
      asSaved: null,
      choosing: null,
    }).run(RestorePlayer.make()),
  update: ($, message) => {
    // Once a save was tried, the session it was saved as: read again, it may count this very run.
    // shortcut: after a reload, or when the watch's copy comes in before the first save, what was
    // asked is the next session's; keep it with each set if that ever misleads
    const asked = $.model.asSaved ?? $.props.session
    const { run } = $.model
    const session = asRun(asked, run)
    // The run moved: kept in this browser too, until it is in the logbook
    const moved = (next: Run, now = $.model.now) =>
      $.model.restored && $.model.saving !== 'saved'
        ? $.evolve({ run: next, now }).run(KeepRun.make({ value: kept(next) }))
        : $.evolve({ run: next, now })
    const forgotten = () =>
      $.evolve({
        run: fresh($.props.session),
        saving: 'idle',
        error: null,
        asSaved: null,
        choosing: null,
      }).run(KeepRun.make({ value: null }))
    return SessionPlayerMessage.match(message, {
      CompletedRestorePlayer: ({ stored, sound, now }) =>
        $.evolve({ run: restored(stored, asked), restored: true, sound, now }),
      CompletedReadClock: ({ tap, now }) => {
        const current = currentOf(session, run)
        switch (tap) {
          case 'start': {
            return moved(begin(session, run, now), now)
          }
          case 'startClock': {
            return moved(startClock(run, now), now)
          }
          case 'finishNow': {
            return current === undefined
              ? $.model
              : moved(
                  finish(
                    session,
                    run,
                    { ...current.entry, seconds: Math.round(elapsedOf(run, now)) },
                    now
                  ),
                  now
                )
          }
          case 'done': {
            return current === undefined
              ? $.model
              : moved(finish(session, run, current.entry, now), now)
          }
          case 'addRest': {
            return moved(addRest(run, now), now)
          }
          case 'skipRest': {
            return moved(advance(session, run, now), now)
          }
          case 'end': {
            return moved(end(run), now)
          }
          case 'save': {
            const sets = loggedSets(session, run.entries)
            const note = Str.trim(run.note)
            return run.started === null || sets.length === 0 || $.model.saving === 'saving'
              ? $.evolve({ now })
              : $.evolve({ saving: 'saving', error: null, asSaved: asked, now }).run(
                  SaveSession.make({
                    time: run.started,
                    finished: instantOf(Math.max(now, Date.parse(run.started))),
                    source: session.source,
                    session: session.session,
                    title: session.title,
                    variant: session.variant,
                    sets,
                    ...(note === '' ? {} : { note: Str.slice(note, 0, 500) }),
                  }).pipe(
                    Command.match({
                      onSuccess: () => SessionPlayerMessage.SucceededSaveSession(),
                      onFailure: (error) =>
                        SessionPlayerMessage.FailedSaveSession({ reason: failureOf(error) }),
                    })
                  )
                )
          }
        }
      },
      Ticked: ({ now }) => {
        const ticked = tick(session, run, now)
        const ping =
          ticked.ping !== null && ticked.ping.what !== $.model.sounded ? ticked.ping : null
        const beep = ping !== null && $.model.sound ? ping : null
        return $.evolve({
          run: ticked.run,
          now,
          sounded: ping === null ? $.model.sounded : ping.what,
        }).run(
          ...(beep === null && ticked.buzz === null
            ? []
            : [Signal.make({ beep, buzz: ticked.buzz })]),
          ...(ticked.run !== run && $.model.restored
            ? [KeepRun.make({ value: kept(ticked.run) })]
            : [])
        )
      },
      ClickedStart: () => $.run(UnlockSound.make(), ReadClock.make({ tap: 'start' })),
      ClickedStartClock: () => $.run(ReadClock.make({ tap: 'startClock' })),
      ClickedFinishNow: () => $.run(ReadClock.make({ tap: 'finishNow' })),
      ClickedDone: () => $.run(ReadClock.make({ tap: 'done' })),
      ClickedAddRest: () => $.run(ReadClock.make({ tap: 'addRest' })),
      ClickedSkipRest: () => $.run(ReadClock.make({ tap: 'skipRest' })),
      ClickedEnd: () => $.run(ReadClock.make({ tap: 'end' })),
      ClickedSave: () => $.run(ReadClock.make({ tap: 'save' })),
      ClickedSkip: () => moved(skip(session, run)),
      ClickedBack: () => moved(back(run)),
      ClickedResume: () => moved(resume(run)),
      // A session begun and not in the logbook is asked about before it goes
      ClickedRestart: () =>
        run.started !== null && $.model.saving !== 'saved'
          ? $.run(ConfirmRestart.make())
          : forgotten(),
      CompletedConfirmRestart: ({ confirmed }) => (confirmed ? forgotten() : $.model),
      Leaving: ({ attempt }) => $.run(ConfirmLeave.make({ attempt })),
      // The block released and the way taken in one update
      CompletedConfirmLeave: ({ attempt, confirmed }) =>
        confirmed
          ? $.evolve({ left: true }).run(Router.Retry.make({ attempt }).pipe(Command.asNoop))
          : $.model,
      ClickedSound: () =>
        $.evolve({ sound: !$.model.sound }).run(KeepSound.make({ on: !$.model.sound })),
      UpdatedKg: ({ kg }) => moved(edit(session, run, { kg })),
      UpdatedReps: ({ reps }) =>
        moved(edit(session, run, { reps: reps === null ? null : Math.round(reps) })),
      // A second tap on the same one takes it back
      ClickedEffort: ({ effort }) =>
        moved(
          edit(session, run, {
            effort: currentOf(session, run)?.entry.effort === effort ? null : effort,
          })
        ),
      ClickedReplace: () =>
        $.evolve({ choosing: session.steps[run.index]?.key ?? null }).run(focusSwapTitle),
      ClickedKeep: () => $.evolve({ choosing: null }).run(focusSwap),
      ChoseReplacement: ({ id }) =>
        Option.match(
          Arr.findFirst(offersOf(session, run).offers, (offered) => offered.id === id),
          {
            onNone: () => $.evolve({ choosing: null }),
            onSome: (by) =>
              moved(replace(session, run, by))
                .evolve({ choosing: null })
                .run(focusName),
          }
        ),
      UpdatedNote: ({ note }) => moved({ ...run, note }),
      SucceededSaveSession: () => $.evolve({ saving: 'saved' }).run(KeepRun.make({ value: null })),
      FailedSaveSession: ({ reason }) => $.evolve({ saving: 'failed', error: reason }),
    })
  },
  subscriptions: ({ model }) => {
    const live = model.run.phase === 'work' || model.run.phase === 'rest'
    return [
      live && Subscription.make('tick', ticks),
      live && Subscription.make('awake', awake),
      live &&
        !model.left &&
        Router.blocked('run', (attempt) => SessionPlayerMessage.Leaving({ attempt })),
    ]
  },
  view: (h, model) => {
    const session = sessionOf(h.props, model)
    const { run } = model
    const current = currentOf(session, run)
    if (run.phase === 'overview' || current === undefined) {
      return Overview(h, session)
    }
    if (run.phase === 'done') {
      return Summary(h, model)
    }
    const steps = session.steps.length
    const started = startedMs(run)
    const mark = recordAt(session, run)
    return h.div.class('player', 'player-running').children(
      h.div.class('player-bar').children(
        h.div
          .class('bar')
          .attr('aria-hidden', 'true')
          .children(h.i.style({ '--share': `${Math.round((run.index / steps) * 100)}%` })),
        h.p
          .class('player-where')
          .children(
            h.strong(whereLabel(session.steps, run.index)),
            started !== null &&
              h.span
                .class('muted')
                .children(` · ${duration(Math.max(0, model.now - started) / 1000)}`)
          ),
        h.button
          .attrs({ type: 'button', 'aria-pressed': `${model.sound}`, 'aria-label': 'Son' })
          .class('icon-button', 'player-sound', !model.sound && 'off')
          .on('click', SessionPlayerMessage.ClickedSound())
          .children(Icon(h, 'bell', 20)),
        h.button
          .attr('type', 'button')
          .class('link', 'player-finish')
          .on('click', SessionPlayerMessage.ClickedEnd())
          .children('Finir')
      ),
      Now(h, model, { session, current, mark }),
      // There from the first step to the last, empty but for what just happened: a screen reader says
      // what comes into it, not what it is mounted with
      h.p
        .key('said')
        .class('sr-only')
        .attr('role', 'status')
        .children(saidOf(session, current.step, mark)),
      h.p
        .class('player-restart')
        .children(
          h.button
            .attr('type', 'button')
            .class('link')
            .on('click', SessionPlayerMessage.ClickedRestart())
            .children('Recommencer la séance')
        )
    )
  },
})

export const SessionPlayer = SessionPlayerNoDeps.pipe(Component.provide(SaveSession.layer))
