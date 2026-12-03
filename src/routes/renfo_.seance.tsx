import { createFileRoute, Link } from '@tanstack/react-router'

import { api } from '#src/api/client.ts'
import { pageTitle } from '#src/components/nav.ts'
import { SessionPlayer } from '#src/components/session-player.tsx'
import { type LightSearch, lightSearch, regressedOf } from '#src/strength/lighter.ts'

// One strength session, guided set after set (see the session player): the programme's (A, B… at
// the gym or at home) or one of the home sessions with a chair, or the programme's in the
// morning's lighter version (light, and the exercises it regresses). Its sets go to the logbook.

type Search = LightSearch & {
  readonly source: 'program' | 'home'
  readonly id: string
  readonly variant: 'gym' | 'maison'
}

export const Route = createFileRoute('/renfo_/seance')({
  validateSearch: (search: Record<string, unknown>): Search => {
    const regress = regressedOf(search)
    return {
      source: search['source'] === 'home' ? 'home' : 'program',
      id:
        typeof search['id'] === 'string' && /^[A-Za-z0-9-]{1,40}$/u.test(search['id'])
          ? search['id']
          : 'A',
      variant: search['variant'] === 'maison' ? 'maison' : 'gym',
      ...(regress === null ? {} : lightSearch(regress)),
    }
  },
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => {
    const regress = regressedOf(deps)
    return api.web.strengthRun({
      source: deps.source,
      id: deps.id,
      variant: deps.variant,
      ...(regress === null ? {} : { light: regress }),
    })
  },
  head: () => ({ meta: [{ title: pageTitle('Séance de renfo') }] }),
  component: Seance,
})

function Seance() {
  const session = Route.useLoaderData()
  return (
    <main className="seance-page">
      <p className="note">
        <Link to="/renfo">← Renfo</Link>
      </p>
      {session === null ? (
        <div className="card">
          <h2>Séance introuvable</h2>
          <p className="note">
            Pas de séance de ce nom, ou aucune phase du programme ne la prévoit.
          </p>
        </div>
      ) : (
        <SessionPlayer
          key={`${session.source}/${session.session}${session.light === null ? '' : '/light'}`}
          session={session}
        />
      )}
    </main>
  )
}
