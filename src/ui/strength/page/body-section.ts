import { Array as Arr, Record as Rec, pipe } from 'effect'
import type { Html } from 'effect/ui/html'

import { heatOf } from '../../../journal/history.ts'
import type { StrengthView } from '../../../strength/strength.ts'
import { BodyScene } from '../../body/body-scene.ts'
import type { CatalogState } from '../../catalog.ts'

import { muscles } from './parts.ts'

// What the week works, on the anatomy model: the muscles of its sessions, the window's pains
// over them, and the same in words under it

// The model without its skin
const SCENE_LAYERS = ['muscle', 'tendon', 'ligament', 'bone'] as const

export const BodySection = <M>(
  h: Html.H<M>,
  options: { readonly view: StrengthView; readonly catalog: CatalogState }
) => {
  const { view, catalog } = options
  // The muscles worked in a role, in words
  const worked = (role: 'primary' | 'secondary') => {
    const names = muscles(
      pipe(
        view.worked,
        Arr.filter((each) => each.role === role),
        Arr.map((each) => each.structure)
      ),
      view.labels
    )
    return names === '' ? '–' : names
  }
  return h.section.class('card renfo-body').children(
    h.h2('Ce que la semaine travaille'),
    h.div
      .class('body-stage renfo-stage')
      .attrs({ role: 'region', 'aria-label': 'Modèle 3D' })
      .children(
        catalog.tag === 'ready'
          ? BodyScene(h, {
              props: {
                catalog: catalog.catalog,
                layers: SCENE_LAYERS,
                side: 'both',
                selected: null,
                pins: view.pins,
                heat: Rec.fromEntries(
                  heatOf(
                    Arr.map(view.pains, (pain) => ({
                      structure: pain.structure,
                      latest_pain: pain.pain,
                    }))
                  )
                ),
                worked: Rec.fromEntries(
                  Arr.map(view.worked, (each) => [each.structure, each.role])
                ),
              },
              fallback: () =>
                h.p
                  .class('note body-stage-note')
                  .children('Vue 3D indisponible sur ce navigateur, la liste dessous dit tout.'),
            })
          : h.p
              .class('note body-stage-note')
              .children(
                catalog.tag === 'loading'
                  ? 'Chargement du modèle…'
                  : 'Modèle anatomique absent, la liste dessous dit tout.'
              )
      ),
    h.p
      .class('renfo-key')
      // Each key with its label, so that a line never parts them
      .children(
        h.span(h.i.class('is-primary'), 'en principal'),
        h.span(h.i.class('is-secondary'), 'en secondaire'),
        h.span(
          h.i.class('is-pain-low'),
          h.i.class('is-pain-mid'),
          h.i.class('is-pain-high'),
          'douleur 0 à 3, 4 à 6, 7 à 10'
        )
      ),
    h.details
      .class('renfo-worked')
      // Without the model, the words are all there is. Its first state only: then the reader's
      .attr('open', catalog.tag === 'absent' ? '' : undefined)
      .children(
        h.summary('Les muscles, en mots'),
        h.dl(
          h.dt('En principal'),
          h.dd(worked('primary')),
          h.dt('En secondaire'),
          h.dd(worked('secondary'))
        )
      )
  )
}
