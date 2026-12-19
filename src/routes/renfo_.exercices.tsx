import { createFileRoute, Link } from '@tanstack/react-router'

import { api } from '#src/api/client.ts'
import { MoveVideoLink } from '#src/components/move-video-link.tsx'
import { pageTitle } from '#src/components/nav.ts'
import { DemoView } from '#src/components/session-player.tsx'

// Every exercise the app runs, shown done in 3D: Garmin's official 3D animations and our
// interactive Garmin-twin 3D studio mannequin for the exercises Garmin does not animate.
export const Route = createFileRoute('/renfo_/exercices')({
  loader: () => api.web.strengthLibrary(),
  head: () => ({ meta: [{ title: pageTitle('Exercices') }] }),
  component: Exercises,
})

function Exercises() {
  const entries = Route.useLoaderData()
  return (
    <main className="exercises-page">
      <p className="note">
        <Link to="/renfo">← Renfo</Link>
      </p>
      <h1>Exercices</h1>
      <p className="sub">
        Tous les exercices des séances en 3D : l’animation Garmin quand elle existe, sinon notre
        mannequin 3D de studio (glisse pour tourner autour, 5 angles, ralenti 0,5×).
      </p>
      <p className="note">
        <Link to="/renfo/bibliotheque">
          Chercher un autre exercice, par muscle ou par matériel →
        </Link>
      </p>
      <div className="grid cols-3">
        {entries.map((entry) => (
          <div className="card exercise" key={entry.id}>
            <h2 className="as-is">{entry.name}</h2>
            <DemoView demo={entry.demo} name={entry.name} lazy />
            <p className="note">{entry.cue}</p>
            {entry.video === null ? null : <MoveVideoLink url={entry.video} name={entry.name} />}
            <p className="note muted">{entry.where.join(' · ')}</p>
          </div>
        ))}
      </div>
    </main>
  )
}
