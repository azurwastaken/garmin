import { Array as Arr, Effect, Result, Schema, String as Str } from 'effect'
import { Base64 } from 'effect/encoding'
import { Command, UiSchema } from 'effect/ui'

import { Refused } from '../../api/rpcs.ts'
import { PhotoJson } from '../../assistant/attachment.ts'
import { InstantSchema, isInstant } from '../../caffeine/intake.ts'
import { SkipReasonJson } from '../../goals/goal.ts'
import type { DayNote } from '../../goals/goal.ts'
import { StatusDay, StatusJson, StatusKindSchema } from '../../morning/status.ts'
import { DoneJson } from '../../say/goals.ts'
import { DraftJson } from '../../say/said.ts'
import type { Draft } from '../../say/said.ts'
import { shrunk } from '../assistant/photo.ts'
import {
  CaffeineTag,
  FoodTag,
  GoalsTag,
  JournalTag,
  MemoryTag,
  StatusTag,
} from '../queries/tags.ts'
import { Api, failureOf } from '../rpc.ts'

// What « Dis-moi » says to itself and asks of the server: Claude's sorting, each draft kept by the
// call that keeps its kind, and what was kept undone (« Annuler »).

// What a day of an action held, said by hand (goals/goal.ts)
const DayNoteJson: Schema.Codec<DayNote> = Schema.Union([
  DoneJson,
  Schema.Struct({ done: Schema.Literal(false), why: Schema.NullOr(SkipReasonJson) }),
])

// What was kept, so that « Annuler » takes it back
export const KeptJson = Schema.Union([
  Schema.Struct({ kind: Schema.Literal('food'), day: StatusDay, ids: Schema.Array(InstantSchema) }),
  Schema.Struct({ kind: Schema.Literal('coffee'), time: InstantSchema }),
  Schema.Struct({ kind: Schema.Literal('thing'), ids: Schema.Array(InstantSchema) }),
  Schema.Struct({ kind: Schema.Literal('note'), time: InstantSchema }),
  Schema.Struct({
    kind: Schema.Literal('status'),
    from: StatusDay,
    status: StatusKindSchema,
    // The period of its key it rewrote, put back by « Annuler »; none: it is deleted
    replaced: Schema.NullOr(StatusJson),
  }),
  Schema.Struct({
    kind: Schema.Literal('goal_log'),
    goal: InstantSchema,
    action: InstantSchema,
    day: StatusDay,
    // What its day held, put back by « Annuler »; none: nothing is said of it any more
    replaced: Schema.NullOr(DayNoteJson),
  }),
  Schema.Struct({
    kind: Schema.Literal('goal_value'),
    goal: InstantSchema,
    day: StatusDay,
    replaced: Schema.NullOr(Schema.Finite),
  }),
])
export type Kept = typeof KeptJson.Type

export const RowJson = Schema.Struct({
  key: Schema.Finite,
  draft: DraftJson,
  editing: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
})
export type Row = typeof RowJson.Type

const ReadyPhotoJson = Schema.Struct({ photo: PhotoJson, thumbnail: Schema.String })

export const SayBoxMessage = UiSchema.TaggedEnum({
  ToggledBox: { open: Schema.Boolean },
  PressedOpen: {},
  ChangedPointer: { desktop: Schema.Boolean },
  UpdatedText: { text: Schema.String },
  ChoseFiles: { files: Schema.Array(Schema.instanceOf(File)) },
  ReadyPhoto: ReadyPhotoJson.fields,
  ClickedRemovePhoto: {},
  SubmittedSay: {},
  ClickedDropReading: {},
  SortedSaid: {
    asked: Schema.Finite,
    drafts: Schema.Array(DraftJson),
    answer: Schema.NullOr(Schema.String),
    dropped: Schema.Array(Schema.String),
    at: Schema.Finite,
  },
  FailedSay: { asked: Schema.Finite, reason: Schema.String },
  ClickedKeepAsIs: {},
  ClickedUsualCoffee: {},
  ClickedKeep: { key: Schema.Finite },
  ClickedKeepAll: {},
  ClickedDrop: { key: Schema.Finite },
  ClickedEdit: { key: Schema.Finite },
  EditedDraft: { key: Schema.Finite, draft: DraftJson },
  CorrectedDraft: { key: Schema.Finite, draft: DraftJson },
  ClickedRestore: {},
  ClickedClose: {},
  KeptDrafts: {
    kept: Schema.Array(Schema.Struct({ key: Schema.Finite, receipt: KeptJson })),
    failed: Schema.Array(Schema.Struct({ key: Schema.Finite, reason: Schema.String })),
  },
  KeptAsIs: { receipt: KeptJson },
  FailedWrite: { reason: Schema.String },
  ClickedUndo: {},
  SucceededUndo: {},
  FailedUndo: { receipts: Schema.Array(KeptJson), reason: Schema.String },
  ExpiredToast: { toast: Schema.Finite },
  ClickedNewSay: {},
})
export type SayMessage = typeof SayBoxMessage.Type

// A photo is made this small before it leaves, which also drops the place the phone wrote in it;
// its thumbnail smaller still, shown beside the field
const PHOTO_EDGE = 1568
const THUMB_EDGE = 192

export class PreparePhoto extends Command.Service<PreparePhoto>()('say/PreparePhoto', {
  args: { file: Schema.instanceOf(File) },
  success: SayBoxMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.succeed(({ file }) =>
      Effect.all([shrunk(file, PHOTO_EDGE), shrunk(file, THUMB_EDGE)]).pipe(
        Effect.match({
          onSuccess: ([photo, thumb]) =>
            SayBoxMessage.ReadyPhoto({
              photo,
              thumbnail: `data:image/jpeg;base64,${Base64.encode(thumb.bytes)}`,
            }),
          onFailure: (error) => SayBoxMessage.FailedWrite({ reason: error.message }),
        })
      )
    )
  )
}

// What was said, sorted by Claude on the server: nothing is saved
export class AskSay extends Command.Service<AskSay>()('say/AskSay', {
  args: {
    asked: Schema.Finite,
    text: Schema.String,
    photo: Schema.NullOr(PhotoJson),
    // Said beside the button: what is kept of the reader goes with a question
    about: Schema.Boolean,
  },
  success: SayBoxMessage,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api
      return ({ asked, text, photo, about }) =>
        (photo === null
          ? api.Say({ text, photo, about })
          : api.Say({ text: Str.isNonEmpty(Str.trim(text)) ? text : null, photo, about })
        ).pipe(
          Effect.match({
            onSuccess: (said) => SayBoxMessage.SortedSaid({ asked, ...said }),
            onFailure: (error) => SayBoxMessage.FailedSay({ asked, reason: failureOf(error) }),
          })
        )
    })
  )
}

const decodeInstant = Schema.decodeUnknownEffect(InstantSchema)

type Calls = typeof Api.Service

// A draft kept by its kind's own call, and what « Annuler » needs to take it back
const keep = (api: Calls, draft: Draft) => {
  switch (draft.kind) {
    case 'food': {
      return Effect.map(
        api.LogFood({
          day: draft.day,
          meal: draft.meal,
          foods: Arr.map(draft.foods, (food) => food.helping),
        }),
        (logged): Kept => ({
          kind: 'food',
          day: logged.day,
          ids: Arr.filter(
            Arr.map(logged.foods, (food) => food.id),
            isInstant
          ),
        })
      )
    }
    case 'coffee': {
      return Effect.map(
        api.LogCaffeine({
          kind: draft.drink,
          mg: draft.mg,
          ...(draft.clock === null ? {} : { day: draft.day, time: draft.clock }),
        }),
        (intake): Kept => ({ kind: 'coffee', time: intake.time })
      )
    }
    case 'thing': {
      return Effect.map(api.Remember({ text: draft.text }), (things): Kept => ({
        kind: 'thing',
        ids: Arr.map(things, (thing) => thing.id),
      }))
    }
    case 'note': {
      return api
        .LogNote({
          day: draft.day,
          text: draft.text,
          ...(draft.body === null ? {} : { body: draft.body }),
        })
        .pipe(
          Effect.flatMap((note) => Effect.orDie(decodeInstant(note.time))),
          Effect.map((time): Kept => ({ kind: 'note', time }))
        )
    }
    case 'status': {
      return Effect.map(
        api.SetStatus({
          from: draft.from,
          kind: draft.status,
          note: draft.note,
          ...(draft.to === null ? {} : { to: draft.to }),
        }),
        ({ saved, replaced }): Kept => ({
          kind: 'status',
          from: saved.from,
          status: saved.kind,
          replaced,
        })
      )
    }
    case 'goal_log': {
      const { goal, action, day, said } = draft
      return Effect.map(
        api.TickAction({ id: goal, action, day, ...said }),
        ({ replaced }): Kept => ({ kind: 'goal_log', goal, action, day, replaced })
      )
    }
    case 'goal_value': {
      const { goal, day, value } = draft
      return Effect.map(api.NoteValue({ id: goal, day, value }), ({ replaced }): Kept => ({
        kind: 'goal_value',
        goal,
        day,
        replaced,
      }))
    }
  }
}

// What a draft's write touches, read again once it is done
const TOUCHED = () => [FoodTag, CaffeineTag, MemoryTag, JournalTag, StatusTag, GoalsTag]

// The drafts kept one after the other: each kept or refused on its own
export class KeepDrafts extends Command.Service<KeepDrafts>()('say/KeepDrafts', {
  args: { rows: Schema.Array(Schema.Struct({ key: Schema.Finite, draft: DraftJson })) },
  success: SayBoxMessage,
  invalidates: TOUCHED,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api
      return ({ rows }) =>
        Effect.map(
          Effect.forEach(rows, ({ key, draft }) =>
            keep(api, draft).pipe(
              Effect.match({
                onSuccess: (receipt) => Result.succeed({ key, receipt }),
                onFailure: (error) => Result.fail({ key, reason: failureOf(error) }),
              })
            )
          ),
          (outcomes) =>
            SayBoxMessage.KeptDrafts({
              kept: Arr.getSuccesses(outcomes),
              failed: Arr.getFailures(outcomes),
            })
        )
    })
  )
}

// The words as they are, into the memory: no Claude
export class KeepAsIs extends Command.Service<KeepAsIs>()('say/KeepAsIs', {
  args: { text: Schema.String },
  success: SayBoxMessage,
  invalidates: TOUCHED,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api
      return ({ text }) =>
        keep(api, { kind: 'thing', text }).pipe(
          Effect.match({
            onSuccess: (receipt) => SayBoxMessage.KeptAsIs({ receipt }),
            onFailure: (error) => SayBoxMessage.FailedWrite({ reason: failureOf(error) }),
          })
        )
    })
  )
}

// A delete the server refused: what it would take back is gone already (only a 500 is no answer)
const isRefused = Schema.is(Refused)
const gone = (error: unknown) => isRefused(error) && error.status !== 500
const deleted = <A, E>(call: Effect.Effect<A, E>) =>
  Effect.catchIf(Effect.asVoid(call), gone, () => Effect.void)

// What was just kept, taken back; what is gone already counts as taken back
const undo = (api: Calls, kept: Kept) => {
  switch (kept.kind) {
    case 'food': {
      return Effect.forEach(kept.ids, (id) => deleted(api.DeleteFood({ day: kept.day, id })), {
        discard: true,
      })
    }
    case 'coffee': {
      return deleted(api.DeleteCaffeine({ time: kept.time }))
    }
    case 'thing': {
      return Arr.isReadonlyArrayNonEmpty(kept.ids)
        ? deleted(api.ForgetThings({ ids: kept.ids }))
        : Effect.void
    }
    case 'note': {
      return deleted(api.DeleteNote({ time: kept.time }))
    }
    case 'status': {
      return kept.replaced === null
        ? deleted(api.DeleteStatus({ from: kept.from, kind: kept.status }))
        : Effect.asVoid(api.SetStatus(kept.replaced))
    }
    case 'goal_log': {
      const { goal, action, day, replaced } = kept
      return deleted(api.TickAction({ id: goal, action, day, ...(replaced ?? { done: false }) }))
    }
    case 'goal_value': {
      return deleted(api.NoteValue({ id: kept.goal, day: kept.day, value: kept.replaced }))
    }
  }
}

// Each receipt undone on its own, the last kept first: two periods of one key put back what stood
// before both. Those that failed come back in their order, to be tried again
export class UndoKept extends Command.Service<UndoKept>()('say/UndoKept', {
  args: { receipts: Schema.Array(KeptJson) },
  success: SayBoxMessage,
  invalidates: TOUCHED,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const api = yield* Api
      return ({ receipts }) =>
        Effect.map(
          Effect.forEach(Arr.reverse(receipts), (kept) =>
            undo(api, kept).pipe(
              Effect.match({
                onSuccess: () => Result.succeed(kept),
                onFailure: (error) => Result.fail({ kept, reason: failureOf(error) }),
              })
            )
          ),
          (outcomes) => {
            const failed = Arr.getFailures(outcomes)
            return Arr.isReadonlyArrayNonEmpty(failed)
              ? SayBoxMessage.FailedUndo({
                  receipts: Arr.reverse(Arr.map(failed, ({ kept }) => kept)),
                  reason: failed[0].reason,
                })
              : SayBoxMessage.SucceededUndo()
          }
        )
    })
  )
}

// « C'est noté. » stays this long, in milliseconds: its line burns down in the same time (motion.css)
export const TOAST_MS = 8000

export const HideToast = Command.make(
  'HideToast',
  { args: { toast: Schema.Finite } },
  ({ toast }) => Effect.as(Effect.sleep(TOAST_MS), SayBoxMessage.ExpiredToast({ toast }))
)
