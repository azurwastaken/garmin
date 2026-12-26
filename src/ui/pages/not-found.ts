import type { Html } from 'effect/ui/html'

import { AppRoute } from '../routes.ts'

// An address that leads nowhere, or to a part that is off: under the night's sky, a compass whose
// needle points nowhere, and the two ways back

const Compass = <M>(h: Html.H<M>) =>
  h.svg
    .class('lost-compass')
    .attrs({ viewBox: '0 0 96 96', 'aria-hidden': 'true' })
    .children(
      h.circle.class('lost-ring').attrs({ cx: '48', cy: '48', r: '40' }),
      h.path.class('lost-ticks').attrs({ d: 'M48 12v8M48 76v8M12 48h8M76 48h8' }),
      h.g
        .class('lost-needle')
        .children(
          h.path.class('lost-north').attrs({ d: 'M48 48 L42 46 L48 22 L54 46 Z' }),
          h.path.class('lost-south').attrs({ d: 'M48 48 L54 50 L48 74 L42 50 Z' })
        ),
      h.circle.class('lost-pin').attrs({ cx: '48', cy: '48', r: '3' })
    )

export const NotFound = <M>(h: Html.H<M>) =>
  h.main
    .class('lost')
    .children(
      Compass(h),
      h.div(
        h.h1('Page introuvable'),
        h.p
          .class('lead')
          .children(
            'Cette adresse ne mène à aucune page de Health. Si c’est une partie éteinte, rallume-la dans les réglages.'
          )
      ),
      h.div
        .class('row')
        .children(
          h.a.class('cta').attr('href', AppRoute.Home.href()).children('Retour à l’accueil'),
          h.a.class('cta', 'quiet').attr('href', AppRoute.Settings.href()).children('Réglages')
        )
    )
