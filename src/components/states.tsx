import { Link, useRouter } from '@tanstack/react-router'

// The router's own states, drawn inside the shell so the navigation stays (router.tsx): a page that
// failed to load, an address that leads nowhere, and a page still loading

// A failed load (most often the network on a phone): say so in plain words and try again, which
// reruns the loaders and clears the error
export function ErrorPage() {
  const router = useRouter()
  return (
    <main className="state" role="alert">
      <h1>Page indisponible</h1>
      <p className="sub">
        Pas de réseau, ou le serveur ne répond pas pour l’instant. Rien n’est perdu : réessaie dans
        un moment.
      </p>
      <button type="button" className="primary" onClick={() => void router.invalidate()}>
        Réessayer
      </button>
    </main>
  )
}

export function NotFoundPage() {
  return (
    <main className="state">
      <h1>Page introuvable</h1>
      <p className="sub">Cette adresse ne mène à aucune page de Jarvis.</p>
      <Link className="cta" to="/">
        Retour à aujourd’hui
      </Link>
    </main>
  )
}

// A thin bar across the top while the next page loads
export function PendingBar() {
  return (
    <div className="pending" role="status">
      <span className="pending-bar" />
      <span className="sr-only">Chargement…</span>
    </div>
  )
}
