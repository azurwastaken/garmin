import {
  Array as Arr,
  Clock,
  Effect,
  Option,
  Result,
  Schema,
  Stream,
  String as Str,
  Struct,
} from 'effect'
import { Command, Component, Subscription, UiSchema } from 'effect/ui'
import { Html, HtmlCommand, HtmlSubscription } from 'effect/ui/html'

import { Json } from '../../api/rpcs.ts'
import type { Instant } from '../../caffeine/intake.ts'
import { longDay } from '../../format.ts'
import type { ActionAdherence } from '../../goals/adherence.ts'
import { amountWords } from '../../goals/goal.ts'
import type { Dose } from '../../goals/goal.ts'
import { fieldNumber, typedNumber } from '../../numbers.ts'
import { Stat } from '../game/parts.ts'
import { Icon } from '../kit/icons.ts'
import type { IconName } from '../kit/icons.ts'
import { AppRoute, goalHref } from '../routes.ts'
import { failureOf, REFETCH_BUDGET } from '../rpc.ts'
import { Device } from '../strength/device.ts'

import { NoteSession } from './commands.ts'
import {
  breathOf,
  dayOf,
  foundOf,
  isUnderWay,
  keptOf,
  lookedAt,
  MINUTE,
  minutesOf,
  MoveJson,
  moved,
  PassedJson,
  readingOf,
  REST,
  sessionIn,
  SessionJson,
  sessionKey,
  SettingsJson,
  StageJson,
} from './guided.ts'
import type { Cycle, Ended, Move, Reading, Session } from './guided.ts'
import { ErrorLine, held } from './parts.ts'

// A guided session on its page: before it, what it will be; while it runs, its clock; then its minutes,
// noted once. The clock is guided.ts's: here its time, what this browser keeps of it, its sound. What is
// kept is the session: each window shows it, and a tap changes it.

// what: the goal's next step; since: the first day its action can be noted for; days: what the last ones
// hold of it
export type Exercise =
  | {
      readonly kind: 'focus'
      readonly name: string
      readonly goal: Instant
      readonly action: Instant
      readonly what: string | null
      readonly dose: Dose
      readonly since: string
      readonly days: ActionAdherence['days']
    }
  | { readonly kind: 'breathing'; readonly name: string }

const WriteJson = UiSchema.TaggedEnum({
  Idle: {},
  Pending: {},
  Refused: { reason: Schema.String },
  Noted: { amount: Schema.Finite },
})

const keptFields = { kept: Schema.NullOr(Schema.String), now: Schema.Finite }

const PlayerMessage = UiSchema.TaggedEnum({
  Found: { session: Schema.NullOr(SessionJson), ...keptFields },
  // What is kept now, four times a second while it is under way, held or not
  Looked: keptFields,
  Clicked: { move: MoveJson },
  Moved: { move: MoveJson, session: SessionJson, ...keptFields },
  Chose: { over: SettingsJson.mapFields(Struct.map(Schema.optionalKey)) },
  ChangedReducedMotion: { reduced: Schema.Boolean },
  UpdatedMinutes: { typed: Schema.String },
  UpdatedSentence: { sentence: Schema.String },
  Submitted: {},
  SucceededNote: { amount: Schema.Finite },
  FailedNote: { reason: Schema.String },
  // Another window's since: nothing was sent, and the page has again what it had
  FoundElsewhere: { session: SessionJson, kept: Schema.NullOr(Schema.String) },
  MovedFocus: { away: Schema.Boolean },
})
type H = Html.H<typeof PlayerMessage.Type>

const look = (key: string) =>
  Effect.gen(function* () {
    const device = yield* Device
    return { kept: yield* device.read(key), now: yield* Clock.currentTimeMillis }
  })

// Written, then read again: a private window keeps nothing
const keep = (key: string, session: Session) =>
  Effect.gen(function* () {
    const device = yield* Device
    yield* device.write(key, keptOf(session))
    return yield* device.read(key)
  })

// Held from here on in every window. Nothing else is written: what is over, or not found, may still be
// another window's to note
const Find = Command.make(
  'Find',
  { args: { key: Schema.String, since: Schema.NullOr(Schema.String) } },
  Effect.fnUntraced(function* ({ key, since }) {
    const { kept, now } = yield* look(key)
    const session = foundOf(kept, since, now)
    return PlayerMessage.Found({
      session,
      kept: session?.stage._tag === 'Paused' ? yield* keep(key, session) : kept,
      now,
    })
  })
)

// A tap is about what the page shows: when another window has changed it since, the page shows that
const Act = Command.make(
  'Act',
  {
    args: {
      key: Schema.String,
      kept: Schema.NullOr(Schema.String),
      session: SessionJson,
      move: MoveJson,
    },
  },
  Effect.fnUntraced(function* ({ key, kept, session, move }) {
    const seen = yield* look(key)
    // Nothing kept is what a page shows before its session, whatever it found there when it came
    const isShown = seen.kept === kept || (seen.kept === null && session.stage._tag === 'Ready')
    if (!isShown) {
      return PlayerMessage.Looked(seen)
    }
    const next = { ...session, stage: moved(session, session.stage, move, seen.now) }
    return PlayerMessage.Moved({
      move,
      session: next,
      kept: yield* keep(key, next),
      now: seen.now,
    })
  })
)

// At every tap, whatever it is: a browser plays nothing before one, and the second changes nothing
const UnlockSound = Command.make('UnlockSound', {}, () =>
  Effect.as(
    Effect.flatMap(Device, (device) => device.unlockSound),
    Component.noop
  )
)

const Chime = Command.make('Chime', { args: { passed: PassedJson } }, ({ passed }) =>
  Effect.as(
    Effect.flatMap(Device, (device) =>
      passed === 'phase' ? device.beep(660, 120) : device.beep(990, 400)
    ),
    Component.noop
  )
)

const looks = (key: string) =>
  Stream.tick('250 millis').pipe(
    Stream.mapEffect(() => look(key)),
    Stream.map((seen) => PlayerMessage.Looked(seen))
  )

const awake = Stream.unwrap(Effect.map(Device, (device) => device.awake))

const Main = Html.ref('Main', 'button')
const Title = Html.ref('Title', 'h2')
const Minutes = Html.ref('Minutes', 'input')
const silent = () => Component.noop
const focusMain = HtmlCommand.focus(Main, silent, { preventScroll: true })
const focusTitle = HtmlCommand.focus(Title, silent)
const focusMinutes = HtmlCommand.focus(Minutes, silent)
// The control that had it may be gone with the stage
const focusOn = ({ stage }: Session) => (stage._tag === 'Ended' ? focusTitle : focusMain)

// A cycle of breathing: its name, what to do, and the whole number of them that makes a session
const CYCLES = {
  4: {
    shown: '4 · 4 · 4 · 4',
    words: 'Inspire, bloque, expire, bloque.',
    planned: '8 cycles · 2 min 08 s',
    over: { cycle: 4, work: 8 * 16_000 },
  },
  5: {
    shown: '5 · 5',
    words: 'Inspire, puis expire.',
    planned: '12 cycles · 2 min',
    over: { cycle: 5, work: 12 * 10_000 },
  },
} as const satisfies Record<Cycle, unknown>

// What a page holds about one session, beside it: the next one begins without
const BLANK = { found: false, typed: null, sentence: '', write: WriteJson.Idle() }
const BEFORE = { chime: false, moves: null, stage: StageJson.Ready() }
// In whole milliseconds: 8,2 minutes are 492 000, which the multiplication makes 491 999,99…
const workOf = (minutes: number) => Math.round(minutes * MINUTE)

const beforeOf = (exercise: Exercise): Session =>
  exercise.kind === 'breathing'
    ? { ...BEFORE, ...CYCLES[4].over, rest: 0 }
    : { ...BEFORE, work: workOf(exercise.dose.target), rest: REST, cycle: null }

const keyOf = (exercise: Exercise) =>
  sessionKey(exercise.kind === 'breathing' ? null : exercise.action)
// null: a breathing is of no action, and nothing is noted of it
const sinceOf = (exercise: Exercise) => (exercise.kind === 'breathing' ? null : exercise.since)
const hrefOf = (exercise: Exercise) =>
  exercise.kind === 'breathing' ? AppRoute.Goals.href() : goalHref(exercise.goal)

// What a day holds of the exercise already
const notedOn = (exercise: Exercise, day: string): number =>
  exercise.kind === 'breathing'
    ? 0
    : Option.match(
        Arr.findFirst(exercise.days, (one) => one.day === day),
        { onNone: () => 0, onSome: ({ amount }) => amount ?? 0 }
      )

// What an end proposes to note: its day, the minutes noted that day before it, the day's total. Sent once
// already, the same total again, or what the day holds since when that is more
const proposedAt = (exercise: Exercise, session: Session, stage: Ended) => {
  const day = dayOf(stage)
  const noted = notedOn(exercise, day)
  return stage.sent === null
    ? { day, before: noted, typed: fieldNumber(minutesOf(session, stage.done, noted)) }
    : { day, before: 0, typed: fieldNumber(Math.max(stage.sent, noted)) }
}

const ELSEWHERE = 'Cette séance a déjà été notée ou quittée dans une autre fenêtre.'
const MAX_MINUTES = 1440
const minutesTyped = (typed: string): Result.Result<number, string> => {
  const minutes = typedNumber(typed)
  return minutes !== null && minutes >= 1 && minutes <= MAX_MINUTES
    ? Result.succeed(minutes)
    : Result.fail('Indique les minutes effectuées.')
}

// As drawn, an hour and a half too: 90:00
const two = (value: number) => Str.padStart(String(value), 2, '0')
const clockWords = (seconds: number) => `${two(Math.floor(seconds / 60))}:${two(seconds % 60)}`

const KICKERS = { focus: 'Concentration', breathing: 'Respiration' } as const

// What it is doing now: its name, what to do, what its clock counts
const wordsOf = (exercise: Exercise, session: Session, { part, worked }: Reading) => {
  if (part === 'rest') {
    return {
      kicker: 'Pause du milieu',
      title: 'Cinq minutes pour souffler.',
      line: `Puis reprendre pour ${clockWords(Math.floor(session.work / 1000) - worked)}.`,
    }
  }
  const { _tag } = session.stage
  const running = _tag === 'Paused' ? 'Minuteur en pause.' : 'Temps restant'
  return {
    kicker: KICKERS[exercise.kind],
    title: exercise.kind === 'breathing' ? CYCLES[session.cycle ?? 4].words : exercise.what,
    line: _tag === 'Ready' ? 'Durée prévue' : running,
  }
}

const Button = (
  h: H,
  look: 'primary' | 'secondary' | 'game-link',
  move: Move,
  words: string,
  icon: IconName | null
) =>
  h.button
    .key(look)
    .attr('type', 'button')
    .class(look)
    .on('click', PlayerMessage.Clicked({ move }))
    .children(icon !== null && Icon(h, icon, 18), words)

const Back = (h: H, exercise: Exercise) =>
  h.a
    .class('game-link')
    .attr('href', hrefOf(exercise))
    .children(Icon(h, 'arrow-left', 18), 'Retour')

const Switch = (
  h: H,
  words: { readonly name: string; readonly about: string },
  on: boolean,
  over: (on: boolean) => Partial<typeof SettingsJson.Type>
) =>
  h.li(
    h.label.class('switch').children(
      h.span.class('switch-words').children(h.strong(words.name), h.small(words.about)),
      h.input
        .attrs({ type: 'checkbox', role: 'switch' })
        .checked(on)
        .on('change', ({ checked }) => PlayerMessage.Chose({ over: over(checked) }))
    )
  )

const Choice = (
  h: H,
  label: string,
  options: ReadonlyArray<{
    readonly words: string
    readonly on: boolean
    readonly over: Partial<typeof SettingsJson.Type>
  }>
) =>
  h.div
    .class('game-tabs')
    .attrs({ role: 'group', 'aria-label': label })
    .children(
      Arr.map(options, ({ words, on, over }) =>
        h.button
          .key(words)
          .attrs({ type: 'button', 'aria-pressed': `${on}` })
          .on('click', PlayerMessage.Chose({ over }))
          .children(words)
      )
    )

const Breathing = (h: H, cycle: Cycle, worked: number, moves: boolean) => {
  const { word, left, size } = breathOf(cycle, worked)
  return h.div
    .key('breath')
    .class('guided-breath')
    .children(
      h.i.style({ '--size': `${moves ? 0.65 + 0.35 * size : 1}` }),
      h.div(
        h.strong.attr('aria-live', 'polite').children(word),
        h.span.attr('aria-hidden', 'true').children(`${left} s`)
      )
    )
}

interface Shown {
  readonly exercise: Exercise
  readonly session: Session
  readonly reading: Reading
  readonly moves: boolean
}

const ClockCard = (h: H, { exercise, session, reading, moves }: Shown) => {
  const { kicker, title, line } = wordsOf(exercise, session, reading)
  const { _tag } = session.stage
  const isReady = _tag === 'Ready'
  const breathes = exercise.kind === 'breathing' && !isReady
  const main = {
    Ready: { move: 'start', words: 'Commencer', icon: 'play' },
    Running: { move: 'pause', words: 'Pause', icon: 'pause' },
    Paused: { move: 'resume', words: 'Reprendre', icon: 'play' },
  } as const
  const { move, words, icon } = main[_tag === 'Ready' || _tag === 'Running' ? _tag : 'Paused']
  return h.section.class('card guided-clock').children(
    h.p.class('kicker').children(Icon(h, 'timer', 16), kicker),
    title !== null && h.h2.key('title').class('guided-title').children(title),
    breathes && Breathing(h, session.cycle ?? 4, reading.worked, moves),
    h.p
      .key('time')
      .class('player-clock guided-time', breathes && 'small')
      .attr('role', 'timer')
      .children(clockWords(reading.left)),
    h.div
      .key('bar')
      .class('bar')
      .attr('aria-hidden', 'true')
      .children(h.i.style({ '--share': `${100 - (100 * reading.left) / reading.total}%` })),
    h.p.key('line').class('note').children(line),
    h.div
      .key('actions')
      .class('coach-actions')
      .children(
        Button(h, 'primary', move, words, icon).ref(Main),
        reading.part === 'rest' && Button(h, 'secondary', 'skip', 'Passer la pause', null),
        isReady
          ? h.a.class('game-link').attr('href', hrefOf(exercise)).children('Retour')
          : Button(h, 'game-link', 'ask', 'Arrêter', 'square')
      )
  )
}

const SideCard = (h: H, { exercise, session, reading, moves }: Shown) => {
  const isReady = session.stage._tag === 'Ready'
  const isBreath = exercise.kind === 'breathing'
  const minutes = (value: number) => ({
    words: amountWords(value, 'min'),
    on: session.work === workOf(value),
    over: { work: workOf(value) },
  })
  const cycle = (value: Cycle) => ({
    words: CYCLES[value].shown,
    on: session.cycle === value,
    over: CYCLES[value].over,
  })
  return h.section.class('card guided-side').children(
    h.h2(isReady ? 'Avant de commencer' : 'Pendant la séance'),
    isReady &&
      !isBreath &&
      Choice(h, 'Durée', [minutes(exercise.dose.short), minutes(exercise.dose.target)]),
    isReady && isBreath && Choice(h, 'Cycle en secondes', [cycle(4), cycle(5)]),
    isReady &&
      isBreath &&
      h.p
        .class('note')
        .children(
          `Chaque nombre indique une durée en secondes. ${CYCLES[session.cycle ?? 4].planned}`
        ),
    h.ul.class('switches').children(
      isReady &&
        !isBreath &&
        Switch(
          h,
          { name: 'Pause à mi-parcours', about: '5 min en plus du temps de travail' },
          session.rest > 0,
          (on) => ({ rest: on ? REST : 0 })
        ),
      isBreath &&
        Switch(
          h,
          { name: 'Mouvement du cercle', about: 'La consigne reste toujours écrite.' },
          moves,
          (on) => ({ moves: on })
        ),
      Switch(
        h,
        {
          name: 'Signal sonore',
          about: isBreath ? 'À chaque changement de phase' : 'À la fin de chaque étape',
        },
        session.chime,
        (chime) => ({ chime })
      )
    ),
    !isReady &&
      !isBreath &&
      Stat(h, { label: 'Travail effectué', value: clockWords(reading.worked), unit: null })
  )
}

// What was done, over the question « Arrêter ici ? » as at the end
const Done = (
  h: H,
  { session, reading }: Shown,
  words: { readonly kicker: string; readonly title: string }
) => [
  h.p.class('kicker').children(Icon(h, 'timer', 16), words.kicker),
  h.h2.ref(Title).attr('tabindex', '-1').class('guided-title').children(words.title),
  Stat(h, { label: 'Temps de pratique', value: clockWords(reading.worked), unit: null }),
  session.rest > 0 && h.p.class('note').children('La pause du milieu est exclue.'),
]

interface FormShown {
  readonly typed: string
  readonly sentence: string
  readonly write: typeof WriteJson.Type
  // Noted that day before this session
  readonly before: number
  // The day its minutes are for, when it is no longer today
  readonly day: string | null
  readonly journal: boolean
}

const Form = (h: H, exercise: Exercise, form: FormShown) => {
  const pending = form.write._tag === 'Pending'
  const error = form.write._tag === 'Refused' ? form.write.reason : null
  const readonly = pending ? '' : undefined
  return h.form
    .class('guided-form')
    .on('submit', PlayerMessage.Submitted())
    .children(
      h.label.class('dose-field').children(
        form.day === null ? 'Minutes à noter' : `Minutes à noter, ${longDay(form.day)}`,
        h.input
          .ref(Minutes)
          .attrs({ type: 'text', inputmode: 'decimal', autocomplete: 'off', readonly })
          .value(form.typed)
          .on('input', ({ value }) => PlayerMessage.UpdatedMinutes({ typed: value }))
      ),
      form.before > 0 &&
        h.p.class('note').children(`Dont ${amountWords(form.before, 'min')} déjà notées.`),
      form.journal &&
        h.label.class('dose-field').children(
          'Une phrase (facultatif)',
          h.textarea
            .attrs({ maxlength: '500', rows: '2', placeholder: 'Ce que je retiens…', readonly })
            .value(form.sentence)
            .on('input', ({ value }) => PlayerMessage.UpdatedSentence({ sentence: value }))
        ),
      ErrorLine(h, error),
      h.div.class('coach-actions').children(
        h.button
          .attrs({ type: 'submit', 'aria-disabled': held(pending) })
          .class('primary')
          .children(Icon(h, 'check', 18), 'Noter la séance'),
        h.a
          .class('game-link')
          .attr('href', hrefOf(exercise))
          .on('click', PlayerMessage.Clicked({ move: 'leave' }))
          .children('Quitter sans noter')
      )
    )
}

const Noted = (h: H, exercise: Exercise, amount: number, sentence: string) =>
  h.section
    .key('noted')
    .class('card guided-end game-paper')
    .children(
      h.p.class('kicker').children(Icon(h, 'circle-check', 16), 'Séance notée'),
      h.h2
        .ref(Title)
        .attr('tabindex', '-1')
        .class('guided-title')
        .children(`${amountWords(amount, 'min')} · ${exercise.name}`),
      sentence !== '' && h.p.class('dose-text').children(sentence),
      Back(h, exercise)
    )

const FoundCard = (h: H) =>
  h.section
    .key('found')
    .class('card dose-action game-paper')
    .children(
      h.span.class('dose-emblem').children(Icon(h, 'rotate-ccw', 20)),
      h.div(
        h.strong.class('dose-name').children('Séance retrouvée'),
        h.span('Le minuteur est en pause. Reprends quand tu veux.')
      )
    )

const Question = (h: H, shown: Shown) =>
  h.section
    .key('question')
    .class('card guided-end')
    .children(
      ...Done(h, shown, { kicker: shown.exercise.name, title: 'Arrêter ici ?' }),
      h.div
        .class('coach-actions')
        .children(
          Button(h, 'primary', 'resume', 'Reprendre', 'play').ref(Main),
          Button(h, 'secondary', 'end', 'Arrêter ici', null)
        )
    )

const endWords = ({ work, stage }: Session) =>
  stage._tag === 'Ended' && stage.done >= work ? 'Séance terminée' : 'Séance écourtée'

// For a screen reader: the step it comes to. The breath says its own words
const saidOf = ({ exercise, session, reading }: Shown): string => {
  const { _tag } = session.stage
  if (_tag === 'Ended') {
    return endWords(session)
  }
  if (_tag !== 'Running' || exercise.kind === 'breathing') {
    return ''
  }
  const { kicker, title } = wordsOf(exercise, session, reading)
  return title === null ? kicker : `${kicker}. ${title}`
}

const GuidedPlayerNoDeps = Html.component({
  name: 'GuidedPlayer',
  props: Schema.Struct({
    exercise: Json<Exercise>(),
    today: Schema.String,
    // The journal is on: a sentence has where to go
    journal: Schema.Boolean,
  }),
  model: Schema.Struct({
    session: SessionJson,
    // What the browser holds of it, as far as this page knows
    ...keptFields,
    // Under way when the page came, until a tap
    found: Schema.Boolean,
    reduced: Schema.Boolean,
    // null: what is proposed
    typed: Schema.NullOr(Schema.String),
    sentence: Schema.String,
    write: WriteJson,
    // The focus went elsewhere in the page: an end that comes by itself leaves it there
    away: Schema.Boolean,
  }),
  message: PlayerMessage,
  // What the browser keeps brings a session back, on Back as on a reload
  restore: false,
}).make({
  init: ($) =>
    $.set({
      session: beforeOf($.props.exercise),
      kept: null,
      now: 0,
      reduced: false,
      away: false,
      ...BLANK,
    }).run(Find.make({ key: keyOf($.props.exercise), since: sinceOf($.props.exercise) })),
  update: ($, message) => {
    const { exercise } = $.props
    const { session, kept, write } = $.model
    const key = keyOf(exercise)
    const act = (move: Move, over = session) => Act.make({ key, kept, session: over, move })
    const unlessAway = <A>(focus: A) => ($.model.away ? [] : [focus])
    const refused = (reason: string, over: Partial<typeof $.model>) =>
      $.evolve({ ...over, write: WriteJson.Refused({ reason }) }).run(...unlessAway(focusMinutes))
    return PlayerMessage.match(message, {
      Found: (seen) =>
        $.evolve({ ...seen, session: seen.session ?? session, found: seen.session !== null }),
      Looked: (seen) => {
        if (seen.kept !== kept) {
          const other = sessionIn(seen.kept, seen.now) ?? beforeOf(exercise)
          return $.evolve({ ...seen, session: other, ...BLANK }).run(...unlessAway(focusOn(other)))
        }
        const { passed, ...looked } = lookedAt(session, $.model.now, seen.now)
        // One held is over at the end of its night, without a sound
        const rings = session.chime && session.stage._tag === 'Running'
        return $.evolve({ ...looked, now: seen.now }).run(
          ...(rings && passed !== null ? [Chime.make({ passed })] : []),
          ...(passed === 'end' ? unlessAway(focusTitle) : [])
        )
      },
      // Left while its note is on its way, it is that note's still: kept until it is written
      Clicked: ({ move }) =>
        write._tag === 'Pending' ? $.model : $.run(act(move), UnlockSound.make()),
      Moved: ({ move, ...seen }) =>
        $.evolve({
          ...seen,
          ...(move === 'start' ? BLANK : { found: $.model.found && move === 'look' }),
        }).run(...(move === 'look' ? [] : [focusOn(seen.session)])),
      Chose: ({ over }) => {
        const next = { ...session, ...over }
        return $.evolve({ session: next }).run(
          ...(session.stage._tag === 'Ready' ? [] : [act('look', next)]),
          UnlockSound.make()
        )
      },
      ChangedReducedMotion: ({ reduced }) => $.evolve({ reduced }),
      UpdatedMinutes: ({ typed }) => $.evolve({ typed }),
      UpdatedSentence: ({ sentence }) => $.evolve({ sentence }),
      Submitted: () => {
        const { stage } = session
        if (exercise.kind === 'breathing' || stage._tag !== 'Ended' || write._tag === 'Pending') {
          return $.model
        }
        const { day, typed: proposed } = proposedAt(exercise, session, stage)
        const typed = $.model.typed ?? proposed
        const sentence = Str.trim($.model.sentence)
        return Result.match(minutesTyped(typed), {
          onFailure: (reason) =>
            $.evolve({ write: WriteJson.Refused({ reason }) }).run(focusMinutes),
          onSuccess: (amount) => {
            // Kept before it is written: a page loaded again sends the same total, never one more
            const next = { ...session, stage: StageJson.Ended({ ...stage, sent: amount }) }
            const sent = kept === null ? null : keptOf(next)
            // Its first answer may have come since: nothing is kept any more, and its day holds it
            const isWritten = stage.sent !== null && notedOn(exercise, day) >= stage.sent
            return $.evolve({ session: next, kept: sent, write: WriteJson.Pending() }).run(
              NoteSession.make({
                goal: exercise.goal,
                action: exercise.action,
                day,
                amount,
                sentence: sentence === '' ? null : sentence,
                kept: isWritten ? [kept, null] : [kept],
                sent,
              }).pipe(
                Command.match({
                  onSuccess: (answer) =>
                    answer === 'noted'
                      ? PlayerMessage.SucceededNote({ amount })
                      : PlayerMessage.FoundElsewhere({ session, kept }),
                  onFailure: (error) => PlayerMessage.FailedNote({ reason: failureOf(error) }),
                }),
                Command.afterRefetch(REFETCH_BUDGET)
              )
            )
          },
        })
      },
      SucceededNote: ({ amount }) =>
        $.evolve({ kept: null, write: WriteJson.Noted({ amount }) }).run(...unlessAway(focusTitle)),
      // What to send again is what was sent, or what its day holds since: no longer what was typed
      FailedNote: ({ reason }) => refused(reason, { typed: null }),
      FoundElsewhere: (before) => refused(ELSEWHERE, before),
      MovedFocus: ({ away }) => $.evolve({ away }),
    })
  },
  subscriptions: ({ model, props }) => {
    const { stage } = model.session
    return [
      isUnderWay(stage) && Subscription.make('looks', keyOf(props.exercise), looks),
      stage._tag === 'Running' && Subscription.make('awake', awake),
      props.exercise.kind === 'breathing' &&
        HtmlSubscription.onMediaQuery('(prefers-reduced-motion: reduce)', (reduced) =>
          PlayerMessage.ChangedReducedMotion({ reduced })
        ),
    ]
  },
  view: (h, model) => {
    const { exercise, today, journal } = h.props
    const { session, now, write, typed, sentence } = model
    const { stage } = session
    const shown: Shown = {
      exercise,
      session,
      reading: readingOf(session, now),
      moves: session.moves ?? !model.reduced,
    }
    const step = () => {
      if (write._tag === 'Noted') {
        return [Noted(h, exercise, write.amount, Str.trim(sentence))]
      }
      if (stage._tag === 'Asked') {
        return [Question(h, shown)]
      }
      if (stage._tag === 'Ended') {
        const { day, before, typed: proposed } = proposedAt(exercise, session, stage)
        const form = {
          typed: typed ?? proposed,
          sentence,
          write,
          before,
          day: day === today ? null : day,
          journal,
        }
        return [
          h.section
            .key('end')
            .class('card guided-end')
            .children(
              ...Done(h, shown, {
                kicker: exercise.kind === 'breathing' ? KICKERS.breathing : exercise.name,
                title: endWords(session),
              }),
              exercise.kind === 'breathing' ? Back(h, exercise) : Form(h, exercise, form)
            ),
        ]
      }
      return [
        model.found && FoundCard(h),
        h.div.key('session').class('guided-grid').children(ClockCard(h, shown), SideCard(h, shown)),
      ]
    }
    return h.div
      .class('guided')
      .on('focusin', () => PlayerMessage.MovedFocus({ away: false }))
      .on('focusout', ({ within }) => PlayerMessage.MovedFocus({ away: !within }))
      .children(
        ...step(),
        h.p
          .key('said')
          .class('sr-only')
          .attr('role', 'status')
          .children(write._tag === 'Noted' ? 'Séance notée' : saidOf(shown))
      )
  },
})

export const GuidedPlayer = GuidedPlayerNoDeps.pipe(Component.provide(NoteSession.layer))
