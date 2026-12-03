import { createFileRoute } from '@tanstack/react-router'

import { pageTitle } from '#src/components/nav.ts'

const ERRORS: Record<string, string> = {
  empty: 'Choisis un mot de passe.',
  mismatch: 'Les deux mots de passe diffèrent.',
}

// The first visit: choose the app's password (the MCP's too). Only while there is none (see
// auth.ts's gate); the form posts to /auth/setup.
export const Route = createFileRoute('/setup')({
  validateSearch: (search: Record<string, unknown>): { readonly error?: string } =>
    typeof search['error'] === 'string' ? { error: search['error'] } : {},
  head: () => ({ meta: [{ title: pageTitle('Premier mot de passe') }] }),
  component: Setup,
})

function Setup() {
  const { error } = Route.useSearch()
  // Own keys only: not `__proto__` and the like
  const message = error !== undefined && Object.hasOwn(ERRORS, error) ? ERRORS[error] : undefined
  return (
    <div className="shell" style={{ maxWidth: 408, paddingTop: '12vh' }}>
      <div className="card">
        <h1>Jarvis</h1>
        <p className="sub">
          Choisis le mot de passe de l'app. Il protège tes données, et Claude s'en sert aussi pour
          les lire. Seule son empreinte est gardée, sur le serveur.
        </p>
        <form className="stack" method="post" action="/auth/setup">
          <label>
            Mot de passe
            <input type="password" name="password" autoComplete="new-password" autoFocus required />
          </label>
          <label>
            Encore
            <input type="password" name="again" autoComplete="new-password" required />
          </label>
          {message === undefined ? null : <div className="error">{message}</div>}
          <button className="primary" type="submit">
            Choisir
          </button>
        </form>
        <p className="note muted">Ensuite, tu connectes ton compte Garmin.</p>
      </div>
    </div>
  )
}
