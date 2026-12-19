import { createFileRoute, Link } from '@tanstack/react-router'

import { api } from '#src/api/client.ts'
import { fmt, plural } from '#src/components/format.ts'
import { MoveVideoLink } from '#src/components/move-video-link.tsx'
import { pageTitle } from '#src/components/nav.ts'
import { DemoView } from '#src/components/session-player.tsx'
import type { Choice, LibraryMove } from '#src/strength/library.ts'

// The exercise library: MoveKit's open data (strength/library.ts), by muscle, equipment and name.
// The app's own animation when it has the movement; its video a tap away on MoveKit's site
interface Asked {
  readonly muscle?: string
  readonly equipment?: string
  readonly q?: string
}

const slug = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z-]{1,40}$/u.test(value)
const typed = (value: unknown) =>
  // A search of digits only reaches here as a number
  typeof value === 'string' || typeof value === 'number' ? String(value).trim().slice(0, 80) : ''

const askedOf = (muscle: unknown, equipment: unknown, q: unknown): Asked => ({
  ...(slug(muscle) ? { muscle } : {}),
  ...(slug(equipment) ? { equipment } : {}),
  ...(typed(q) === '' ? {} : { q: typed(q) }),
})

export const Route = createFileRoute('/renfo_/bibliotheque')({
  validateSearch: (search: Record<string, unknown>): Asked =>
    askedOf(search['muscle'], search['equipment'], search['q']),
  loaderDeps: ({ search }) => ({
    muscle: search.muscle ?? null,
    equipment: search.equipment ?? null,
    text: search.q ?? null,
  }),
  loader: ({ deps }) => api.web.moveLibrary(deps),
  head: () => ({ meta: [{ title: pageTitle('Bibliothèque') }] }),
  component: Library,
})

function Library() {
  const { total, muscles, equipment, found, moves } = Route.useLoaderData()
  const search = Route.useSearch()
  const navigate = Route.useNavigate()
  const asked = Object.keys(search).length > 0
  const home = equipment.find((choice) => choice.id === 'maison')
  return (
    <main className="library-page">
      <p className="note">
        <Link to="/renfo">← Renfo</Link>
      </p>
      <h1>Bibliothèque</h1>
      <p className="sub">
        {fmt(total)} exercices : comment les faire, les muscles qu’ils travaillent, le matériel
        qu’ils demandent.
      </p>
      <form
        className="library-asked"
        role="search"
        onSubmit={(event) => {
          event.preventDefault()
          const q = new FormData(event.currentTarget).get('q')
          void navigate({ search: askedOf(search.muscle, search.equipment, q) })
        }}
      >
        <div className="library-name">
          <label>
            <span>Nom</span>
            <input
              // The address' own words, after a back or a clear
              key={search.q ?? ''}
              type="search"
              name="q"
              enterKeyHint="search"
              maxLength={80}
              placeholder="fente, pompe, mollets…"
              defaultValue={search.q ?? ''}
            />
          </label>
          <button type="submit" className="primary">
            Chercher
          </button>
        </div>
        <Filter
          label="Muscle"
          any="Tous les muscles"
          value={search.muscle}
          choices={muscles}
          onChoose={(muscle) =>
            void navigate({ search: askedOf(muscle, search.equipment, search.q) })
          }
        />
        <Filter
          label="Matériel"
          any="Tout le matériel"
          value={search.equipment}
          choices={equipment}
          onChoose={(chosen) => void navigate({ search: askedOf(search.muscle, chosen, search.q) })}
        />
      </form>

      {asked ? (
        <>
          <p className="sub" role="status">
            {found === 0 ? 'Aucun exercice pour ces choix.' : plural(found, 'exercice')}
            {moves.length < found ? `, les ${fmt(moves.length)} premiers ici` : ''}
            {' · '}
            <Link to="/renfo/bibliotheque" search={{}}>
              Tout effacer
            </Link>
          </p>
          <ul className="library-moves">
            {moves.map((move) => (
              <Move key={move.slug} move={move} />
            ))}
          </ul>
        </>
      ) : (
        <nav aria-label="Muscles">
          <ul className="library-index">
            {muscles.map((muscle) => (
              <li key={muscle.id}>
                <Link to="/renfo/bibliotheque" search={{ muscle: muscle.id }}>
                  {muscle.label} <span className="muted">{fmt(muscle.count)}</span>
                </Link>
              </li>
            ))}
          </ul>
          {home === undefined ? null : (
            <p className="note">
              <Link to="/renfo/bibliotheque" search={{ equipment: home.id }}>
                Les {fmt(home.count)} exercices à faire à la maison, avec une chaise →
              </Link>
            </p>
          )}
        </nav>
      )}

      <p className="note muted">
        Données :{' '}
        <a href="https://movekit.com" target="_blank" rel="noopener noreferrer">
          MoveKit
        </a>
        ,{' '}
        <a
          href="https://creativecommons.org/licenses/by/4.0/deed.fr"
          target="_blank"
          rel="noopener noreferrer"
        >
          CC BY 4.0
        </a>
        , abrégées. Les vidéos restent sur leur site.
      </p>
    </main>
  )
}

function Filter({
  label,
  any,
  value,
  choices,
  onChoose,
}: {
  readonly label: string
  readonly any: string
  readonly value: string | undefined
  readonly choices: ReadonlyArray<Choice>
  readonly onChoose: (id: string) => void
}) {
  return (
    <label>
      <span>{label}</span>
      <select value={value ?? ''} onChange={(event) => onChoose(event.target.value)}>
        <option value="">{any}</option>
        {choices.map((choice) => (
          <option
            key={choice.id}
            value={choice.id}
            disabled={choice.count === 0 && choice.id !== value}
          >
            {choice.label} ({fmt(choice.count)})
          </option>
        ))}
      </select>
    </label>
  )
}

function Move({ move }: { readonly move: LibraryMove }) {
  return (
    <li>
      <div>
        <h2 className="as-is">{move.name}</h2>
        <p className="note">{move.how}</p>
        <p className="note muted">
          {[
            move.muscles.join(', '),
            ...(move.secondary.length === 0 ? [] : [`aussi ${move.secondary.join(', ')}`]),
            move.equipment.join(', '),
            move.level,
          ].join(' · ')}
        </p>
        <MoveVideoLink url={move.url} name={move.name} />
      </div>
      {move.demo === null ? null : <DemoView demo={move.demo} name={move.name} lazy />}
    </li>
  )
}
