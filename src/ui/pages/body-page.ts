import { Option, Schema, Array as Arr, pipe, Record as Rec, String as Str } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import { Head, UiSchema } from 'effect/ui'
import { Html } from 'effect/ui/html'

import { wholeName } from '../../anatomy/area.ts'
import { LAYERS, structureLabel, structureOf } from '../../anatomy/catalog.ts'
import type { Catalog, Layer as BodyLayer, SideFilter } from '../../anatomy/catalog.ts'
import { BODY_PERIODS } from '../../api/periods.ts'
import type { BodyHistoryView } from '../../api/views.ts'
import { unbroken } from '../../format.ts'
import { SIDES } from '../../journal/body-terms.ts'
import type { Side } from '../../journal/body-terms.ts'
import { heatOf } from '../../journal/history.ts'
import type { BodyPin } from '../../journal/history.ts'
import { BodyPointJson, BodyScene, LayerJson, SideFilterJson } from '../body/body-scene.ts'
import { PainForm } from '../body/pain-form.ts'
import { AreaView, PainRows } from '../body/pain-list.ts'
import { StructureList } from '../body/structure-list.ts'
import { bodyLead } from '../body/words.ts'
import { catalogState, GetCatalog } from '../catalog.ts'
import { GetBodyHistory } from '../queries/get-body-history.ts'
import { AppRoute } from '../routes.ts'

// The body map: the anatomy model large, the question « Où as-tu mal ? » as the way in, a pain
// noted in three taps (where, how much, a note if wanted) and written to the journal (the MCP's
// body_history reads them back for Claude). Beside it from 1024 px, under it before, the period's
// pains by area, each with its trend and a physio's rule of thumb; a tap on one turns the model to
// it. Every structure and every pain is reachable without the 3D view too.

type Period = (typeof BODY_PERIODS)[number]

const PERIOD_LABEL: Record<Period, string> = { 7: '7 jours', 30: '30 jours', 90: '90 jours' }

const SIDE_FILTERS: ReadonlyArray<readonly [SideFilter, string]> = [
  ['both', 'Les deux'],
  ['right', 'Droit'],
  ['left', 'Gauche'],
]

const SideJson = Schema.Literals(SIDES)

// What the pane opens above its list: nothing, a pain being placed on a structure (with the point
// touched on the model, if any, and the side of the area noted again, else the structure's own), an
// area from the list, or the area of a note (a pin on the model, a pain just written)
const Panel = UiSchema.TaggedEnum({
  None: {},
  Report: {
    id: Schema.String,
    point: Schema.NullOr(BodyPointJson),
    side: Schema.NullOr(SideJson),
    // The figure it starts on: an old note's, told again
    pain: Schema.NullOr(Schema.Finite),
  },
  Area: { structure: Schema.String, side: SideJson },
  Pin: { time: Schema.String },
})

// oxlint-disable-next-line eslint/no-redeclare -- one name for the schema and its type
const BodyPageMessage = UiSchema.TaggedEnum({
  ToggledLayer: { layer: LayerJson },
  SelectedSide: { side: SideFilterJson },
  HoveredStructure: { id: Schema.NullOr(Schema.String) },
  PickedStructure: {
    id: Schema.String,
    point: Schema.NullOr(BodyPointJson),
    side: Schema.NullOr(SideJson),
    pain: Schema.NullOr(Schema.Finite),
  },
  ClickedPin: { time: Schema.String },
  OpenedArea: { structure: Schema.String, side: SideJson },
  ClosedPanel: {},
  SavedPain: { time: Schema.String },
})
type BodyPageMessage = typeof BodyPageMessage.Type

const BodyPageDef = Html.component({
  name: 'BodyPage',
  props: Schema.Struct({ route: AppRoute.subset(['Body']) }),
  model: Schema.Struct({
    // The layers not peeled
    layers: Schema.Array(LayerJson),
    side: SideFilterJson,
    hovered: Schema.NullOr(Schema.String),
    panel: Panel,
  }),
  message: BodyPageMessage,
  queries: {
    history: { query: GetBodyHistory, args: ({ props }) => ({ days: props.route.search.days }) },
    catalog: { query: GetCatalog, args: () => ({}) },
  },
  // Back finds the pointer off the model
  restore: (model) => ({ ...model, hovered: null }),
})

type H = Html.H<BodyPageMessage>

// A form of its own per structure and point clicked
const formKey = (id: string, point: typeof BodyPointJson.Type | null) =>
  `${id}/${
    point === null
      ? ''
      : pipe(
          point,
          Arr.map((coordinate) => String(coordinate)),
          Arr.join(',')
        )
  }`

// The area a panel shows, as structure and side: from the list, or from one of its notes
const areaOfPanel = (
  panel: typeof Panel.Type,
  pins: ReadonlyArray<BodyPin>
): { readonly structure: string; readonly side: Side } | null =>
  Panel.match(panel, {
    Area: ({ structure, side }) => ({ structure, side }),
    Pin: ({ time }) =>
      pipe(
        Arr.findFirst(pins, (pin) => pin.time === time),
        Option.map((pin) => ({ structure: pin.body.structure, side: pin.body.side })),
        Option.getOrNull
      ),
    Report: () => null,
    None: () => null,
  })

// The latest point touched on an area, which the model turns to and a new note starts from
const pointOfArea = (
  pins: ReadonlyArray<BodyPin>,
  area: { readonly structure: string; readonly side: Side }
) =>
  pipe(
    Arr.findLast(
      pins,
      (pin) =>
        pin.body.structure === area.structure &&
        pin.body.side === area.side &&
        pin.body.point !== undefined
    ),
    Option.flatMapNullishOr((pin) => pin.body.point),
    Option.getOrNull
  )

// A new note on an area, from its latest point touched, and from `pain` when told again
const retold = (
  read: BodyHistoryView,
  area: { readonly structure: string; readonly side: Side },
  pain: number | null
) =>
  BodyPageMessage.PickedStructure({
    id: area.structure,
    point: pointOfArea(read.pins, area),
    side: area.side,
    pain,
  })

const Controls = (h: H, layers: ReadonlyArray<BodyLayer>, side: SideFilter) =>
  h.details.class('body-layers').children(
    h.summary('Couches et côté'),
    h.p.class('note').children('Retire une couche pour atteindre les zones profondes.'),
    h.fieldset(
      h.legend('Couches'),
      Arr.map(LAYERS, (layer) =>
        h.label
          .key(layer.id)
          .class('body-check')
          .children(
            h.input
              .attr('type', 'checkbox')
              .checked(layers.includes(layer.id))
              .on('change', BodyPageMessage.ToggledLayer({ layer: layer.id })),
            layer.label
          )
      )
    ),
    h.fieldset(
      h.legend('Côté'),
      Arr.map(SIDE_FILTERS, ([value, label]) =>
        h.label
          .key(value)
          .class('body-check')
          .children(
            h.input
              .attrs({ type: 'radio', name: 'body-side' })
              .checked(side === value)
              .on('change', BodyPageMessage.SelectedSide({ side: value })),
            label
          )
      )
    )
  )

const Periods = (h: H, days: Period) =>
  h.nav
    .class('periods')
    .attr('aria-label', 'Période')
    .children(
      Arr.map(BODY_PERIODS, (period) =>
        h.a
          .key(String(period))
          .attr('href', AppRoute.Body.href({ search: { days: period } }))
          .attr('aria-current', period === days ? 'page' : undefined)
          .class(period === days && 'on')
          .children(PERIOD_LABEL[period])
      )
    )

// The period's pains by area, the worst now first, under their period
const Pains = (
  h: H,
  history: BodyHistoryView,
  days: Period,
  opened: { readonly structure: string; readonly side: Side } | null
) =>
  h.section.class('body-pains').children(
    h.div.class('body-pains-head').children(h.h2('Tes douleurs'), Periods(h, days)),
    history.structures.length === 0
      ? h.p.class('note').children('Aucune douleur notée sur cette période.')
      : PainRows(h, history, opened, {
          open: (trend) =>
            BodyPageMessage.OpenedArea({ structure: trend.structure, side: trend.side }),
          retell: (trend) => retold(history, trend, trend.latest_pain),
        })
  )

// How the page reads the notes, folded at its end
const Method = (h: H) =>
  h.details.children(
    h.summary('Comment c’est calculé'),
    h.p(
      'Une zone prend la couleur de sa douleur la plus forte sur la période. Un point marque chaque note là où tu as touché le corps. La tendance compare ta dernière note à celle d’avant.'
    ),
    h.p(
      'Ce que dirait un kiné suit les règles de l’accueil, tirées du modèle de suivi de la douleur (Silbernagel, 2007). À la jambe, pas de course à 5 sur 10 ou plus, course en facile dès 3. La douleur doit être retombée le lendemain matin. C’est une règle de prudence, pas un diagnostic.'
    ),
    h.p('Ce que tu notes va au journal, où Claude le retrouve quand tu lui parles d’une douleur.')
  )

// The model's sources, folded: ATTRIBUTION.md's required lines (CC BY-SA) kept word for word, each
// source named by its link
const Credits = (h: H) =>
  h.details.class('body-credits').children(
    h.summary('Sources'),
    h.p(
      'Le corps en 3D vient de deux atlas d’anatomie libres. Il est modifié ici (sélection, tendons séparés, compression) et diffusé sous la même licence, CC BY-SA 4.0.'
    ),
    h.ul.children(
      h.li(
        h.a
          .attrs({ href: 'https://www.z-anatomy.com', target: '_blank', rel: 'noreferrer' })
          .children('Z-Anatomy'),
        ', l’atlas, et ',
        h.a
          .attrs({
            href: 'https://github.com/Z-Anatomy/Models-of-human-anatomy',
            target: '_blank',
            rel: 'noreferrer',
          })
          .children('ses modèles'),
        h.small('Z-Anatomy – The libre 3D atlas of anatomy – CC BY-SA 4.0')
      ),
      h.li(
        h.a
          .attrs({
            href: 'https://dbarchive.biosciencedbc.jp/en/bodyparts3d/download.html',
            target: '_blank',
            rel: 'noreferrer',
          })
          .children('BodyParts3D'),
        h.small('BodyParts3D, © The Database Center for Life Science, CC BY-SA 2.1 JP')
      )
    )
  )

export const BodyPage = BodyPageDef.make({
  init: () => ({
    layers: Arr.map(LAYERS, (layer) => layer.id),
    side: 'both',
    hovered: null,
    panel: Panel.None(),
  }),
  update: {
    ToggledLayer: ($, { layer }) =>
      $.evolve({
        layers: (layers) =>
          Arr.flatMap(LAYERS, ({ id }) => (layers.includes(id) === (id === layer) ? [] : [id])),
      }),
    SelectedSide: ($, { side }) => $.evolve({ side }),
    HoveredStructure: ($, { id }) => $.evolve({ hovered: id }),
    PickedStructure: ($, { id, point, side, pain }) =>
      $.evolve({ panel: Panel.Report({ id, point, side, pain }) }),
    ClickedPin: ($, { time }) => $.evolve({ panel: Panel.Pin({ time }) }),
    OpenedArea: ($, { structure, side }) => $.evolve({ panel: Panel.Area({ structure, side }) }),
    ClosedPanel: ($) => $.evolve({ panel: Panel.None() }),
    // After a write: the new pain's area open (its pin is in the history read again)
    SavedPain: ($, { time }) => $.evolve({ panel: Panel.Pin({ time }) }),
  },
  head: () => [Head.title('Corps')],
  view: (h, model) => {
    const days = h.props.route.search.days
    const history = Option.getOrNull(AsyncResult.value(h.queries.history))

    // The pane's panel: the form of the structure picked, or the area opened
    const PanelView = (catalog: Catalog, read: BodyHistoryView) => {
      if (model.panel._tag === 'Report') {
        const { id, point, side, pain } = model.panel
        const structure = structureOf(catalog, id)
        return (
          structure !== undefined &&
          PainForm(h, {
            key: formKey(id, point),
            props: {
              id,
              structure,
              side: side ?? structure.side,
              point,
              pain,
              days,
              today: read.to,
            },
            onEmit: {
              Saved: ({ time }) => BodyPageMessage.SavedPain({ time }),
              Closed: () => BodyPageMessage.ClosedPanel(),
            },
          })
        )
      }
      const area = areaOfPanel(model.panel, read.pins)
      const trend =
        area === null
          ? undefined
          : Option.getOrUndefined(
              Arr.findFirst(
                read.structures,
                (candidate) =>
                  candidate.structure === area.structure && candidate.side === area.side
              )
            )
      if (area === null || trend === undefined) {
        return false
      }
      return AreaView(
        h,
        {
          trend,
          period: read,
          pins: Arr.filter(
            read.pins,
            (pin) => pin.body.structure === area.structure && pin.body.side === area.side
          ),
        },
        {
          close: BodyPageMessage.ClosedPanel(),
          noteAgain: retold(read, trend, null),
          retell: retold(read, trend, trend.latest_pain),
        }
      )
    }

    const Atlas = (catalog: Catalog, read: BodyHistoryView) => {
      const hovered = model.hovered === null ? undefined : structureOf(catalog, model.hovered)
      const area = areaOfPanel(model.panel, read.pins)
      const focus = area === null ? null : pointOfArea(read.pins, area)
      return h.div.class('with-pane body-atlas').children(
        h.div.class('body-main').children(
          h.div.class('body-ask').children(
            h.h2('Où as-tu mal ?'),
            h.p
              .class('body-readout')
              .attr('aria-live', 'polite')
              .children(
                hovered === undefined
                  ? [
                      h.span.class('hint-mouse').children('Clique sur le corps là où ça fait mal.'),
                      h.span.class('hint-touch').children('Touche le corps là où ça fait mal.'),
                    ]
                  : Str.capitalize(wholeName(structureLabel(hovered.french, hovered.side)))
              )
          ),
          h.section
            .class('body-stage')
            .attr('aria-label', 'Modèle 3D')
            .children(
              BodyScene(h, {
                props: {
                  catalog,
                  layers: model.layers,
                  side: model.side,
                  selected: Panel.match(model.panel, {
                    Report: ({ id }) => id,
                    Area: () => area?.structure ?? null,
                    Pin: () => area?.structure ?? null,
                    None: () => null,
                  }),
                  pins: read.pins,
                  heat: Rec.fromEntries(heatOf(read.structures)),
                  ...(focus === null ? {} : { focus }),
                },
                onEmit: {
                  Hovered: ({ id }) => BodyPageMessage.HoveredStructure({ id }),
                  Picked: ({ id, point }) =>
                    BodyPageMessage.PickedStructure({ id, point, side: null, pain: null }),
                  ClickedPin: ({ time }) => BodyPageMessage.ClickedPin({ time }),
                },
                // The scene fails alone (no WebGL): the list and the search still do everything
                fallback: () =>
                  h.p
                    .class('note body-stage-note')
                    .children(
                      'Le corps en 3D ne s’affiche pas sur ce navigateur. Cherche la zone dans la liste.'
                    ),
              })
            )
        ),
        h.div.class('pane body-side').children(
          PanelView(catalog, read),
          Pains(h, read, days, area),
          StructureList(h, {
            props: { catalog, layers: model.layers, side: model.side },
            onEmit: {
              Picked: ({ id }) =>
                BodyPageMessage.PickedStructure({ id, point: null, side: null, pain: null }),
            },
          }),
          Controls(h, model.layers, model.side)
        )
      )
    }

    const Model = () => {
      const catalog = catalogState(h.queries.catalog)
      if (catalog.tag === 'loading') {
        return h.p.class('note').children('Chargement du modèle…')
      }
      if (catalog.tag === 'absent') {
        return h.div
          .class('note')
          .children(
            h.p('Le modèle 3D du corps n’est pas installé sur le serveur.'),
            h.details
              .class('install')
              .children(
                h.summary('Installation'),
                h.p(
                  'Copie le dossier anatomy/ (runner.glb, structures.json) dans le dossier de données du serveur, puis recharge la page.'
                )
              )
          )
      }
      if (catalog.tag === 'failed') {
        return h.p.class('error').children('Le modèle du corps ne se charge pas. Recharge la page.')
      }
      // A reload that failed keeps the pains read before it
      if (history !== null) {
        return Atlas(catalog.catalog, history)
      }
      return AsyncResult.isFailure(h.queries.history)
        ? h.p.attr('role', 'alert').children('Les douleurs ne se chargent pas.')
        : h.p.class('muted').children('Chargement…')
    }

    return h.main.class('body-page').children(
      h.header.class('page-head').children(
        h.div(
          h.h1('Corps'),
          history !== null &&
            h.p.class('lead').children(
              unbroken(
                bodyLead(
                  Arr.map(history.structures, (trend) => ({
                    ...trend,
                    label: trend.names?.label ?? null,
                  })),
                  days,
                  history.to
                )
              )
            )
        )
      ),
      Model(),
      h.div.class('card folds').children(Method(h), Credits(h))
    )
  },
})
