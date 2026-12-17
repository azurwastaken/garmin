import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

import { api } from '#src/api/client.ts'
import type { LoginAnswer, StravaView, WithingsView } from '#src/api/web.ts'
import { pageTitle } from '#src/components/nav.ts'
import type { ConnectResult as StravaResult } from '#src/strava/sync.ts'
import type { Sent } from '#src/strava/upload.ts'
import type { ConnectResult } from '#src/withings/sync.ts'
import type { YazioLoginResult, YazioStatus } from '#src/yazio/sync.ts'

// What the Withings callback came to: a fixed word, never Withings' text
const CONNECTED: Record<ConnectResult, { readonly good: boolean; readonly text: string }> = {
  connected: { good: true, text: 'Withings connecté : la première synchro démarre.' },
  denied: { good: false, text: 'Withings : accès refusé ou annulé.' },
  failed: {
    good: false,
    text: 'Withings : la connexion a échoué (voir les logs du serveur), réessaie.',
  },
  off: { good: false, text: "Withings n'est pas configuré sur le serveur." },
}
const isResult = (value: unknown): value is ConnectResult =>
  typeof value === 'string' && Object.hasOwn(CONNECTED, value)

// What the Strava callback came to, the same way
const STRAVA_CONNECTED: Record<StravaResult, { readonly good: boolean; readonly text: string }> = {
  connected: { good: true, text: 'Strava connecté : tes prochaines activités y partent.' },
  denied: { good: false, text: 'Strava : accès refusé ou annulé.' },
  scope: {
    good: false,
    text: "Strava : laisse cochée l'autorisation d'envoyer des activités, sinon l'app ne peut rien y mettre.",
  },
  failed: {
    good: false,
    text: 'Strava : la connexion a échoué (voir les logs du serveur), réessaie.',
  },
  off: { good: false, text: "Strava n'est pas configuré sur le serveur." },
}
const isStravaResult = (value: unknown): value is StravaResult =>
  typeof value === 'string' && Object.hasOwn(STRAVA_CONNECTED, value)

// The Garmin account: is it connected, log it in (email, password, then the MFA code), sync now,
// the last syncs, Withings, Strava and Yazio, then how it works, folded
export const Route = createFileRoute('/garmin')({
  // How the Withings or Strava connection went (its callback's redirect)
  validateSearch: (
    search: Record<string, unknown>
  ): { withings?: ConnectResult; strava?: StravaResult } => ({
    ...(isResult(search['withings']) ? { withings: search['withings'] } : {}),
    ...(isStravaResult(search['strava']) ? { strava: search['strava'] } : {}),
  }),
  loader: () => api.web.garmin(),
  head: () => ({ meta: [{ title: pageTitle('Connexion Garmin') }] }),
  component: GarminPage,
})

const when = (iso: string | null) =>
  iso === null
    ? '–'
    : new Date(iso).toLocaleString('fr-FR', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Europe/Paris',
      })

const field = (form: FormData, name: string) => {
  const value = form.get(name)
  return typeof value === 'string' ? value : ''
}

type Step =
  | { readonly kind: 'credentials' }
  | { readonly kind: 'mfa'; readonly id: string; readonly method: string }
  | { readonly kind: 'done'; readonly account: string }

function LoginForm({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState<Step>({ kind: 'credentials' })
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const answer = (result: LoginAnswer) => {
    if (result.status === 'error') setError(result.message)
    else if (result.status === 'mfa') {
      setError(null)
      setStep({ kind: 'mfa', id: result.id, method: result.method })
    } else {
      setError(null)
      setStep({ kind: 'done', account: result.account })
      onDone()
    }
  }

  const submit = (
    event: React.SubmitEvent<HTMLFormElement>,
    send: (form: FormData) => Promise<LoginAnswer>
  ) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setPending(true)
    send(form)
      .then(answer)
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => setPending(false))
  }

  if (step.kind === 'done') {
    return (
      <p className="note">
        <span className="status good">Connecté : {step.account}</span> La première synchro démarre.
      </p>
    )
  }

  if (step.kind === 'mfa') {
    return (
      <form
        className="stack"
        onSubmit={(event) =>
          submit(event, (form) => api.web.garminMfa({ id: step.id, code: field(form, 'code') }))
        }
      >
        <p className="note">
          Garmin vient d'envoyer un code à 6 chiffres{' '}
          {step.method === 'email' ? 'par email' : `(${step.method})`}. Il reste valable quelques
          minutes.
        </p>
        <label>
          Code reçu
          <input
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{4,8}"
            maxLength={8}
            autoFocus
            required
          />
        </label>
        {error ? <div className="error">{error}</div> : null}
        <div className="row">
          <button className="primary" type="submit" disabled={pending}>
            {pending ? 'Vérification…' : 'Valider'}
          </button>
          <button
            className="secondary"
            type="button"
            onClick={() => setStep({ kind: 'credentials' })}
          >
            Recommencer
          </button>
        </div>
      </form>
    )
  }

  return (
    <form
      className="stack"
      onSubmit={(event) =>
        submit(event, (form) =>
          api.web.garminLogin({
            email: field(form, 'email'),
            password: field(form, 'password'),
          })
        )
      }
    >
      <label>
        Email Garmin
        <input name="email" type="email" autoComplete="username" required />
      </label>
      <label>
        Mot de passe Garmin
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {error ? <div className="error">{error}</div> : null}
      <button className="primary" type="submit" disabled={pending}>
        {pending ? 'Connexion à Garmin… (jusqu’à 30 s)' : 'Se connecter à Garmin'}
      </button>
      <p className="note muted">
        Le mot de passe part directement à Garmin et n'est jamais enregistré.
      </p>
    </form>
  )
}

function WithingsCard({ view, onChange }: { view: WithingsView; onChange: () => void }) {
  const { withings: result } = Route.useSearch()
  const connected = result === undefined ? undefined : CONNECTED[result]
  const last = view.last
  return (
    <div className="card">
      <h2>Withings</h2>
      {connected ? (
        <p className="note">
          <span className={`status ${connected.good ? 'good' : 'bad'}`}>{connected.text}</span>
        </p>
      ) : null}
      {view.configured ? (
        <>
          <p>
            {view.user_id === null ? (
              <span className="status bad">Non connecté</span>
            ) : last?._tag === 'LoggedOut' ? (
              <span className="status bad">Withings a refusé la session : reconnecte-toi</span>
            ) : (
              <span className="status good">Connecté : utilisateur {view.user_id}</span>
            )}
          </p>
          <div className="table-wrap">
            <table>
              <tbody>
                {view.saved_at === null ? null : (
                  <tr>
                    <td className="muted">Session enregistrée</td>
                    <td>{when(view.saved_at)}</td>
                  </tr>
                )}
                <tr>
                  <td className="muted">Synchro</td>
                  <td>
                    {last === null
                      ? '–'
                      : last._tag === 'Synced'
                        ? `dernière le ${when(last.at)} (${last.files_written} mois)`
                        : `échec le ${when(last.at)} : ${last.error.split('\n')[0] ?? ''}`}
                  </td>
                </tr>
                <tr>
                  <td className="muted">URL de callback</td>
                  <td>
                    <code>{view.redirect_uri}</code>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <form method="get" action="/withings/connect">
              <button className="primary" type="submit">
                {view.user_id === null ? 'Connecter Withings' : 'Reconnecter Withings'}
              </button>
            </form>
            {view.user_id === null ? null : (
              <button
                className="secondary"
                onClick={() => {
                  if (window.confirm('Oublier la session Withings ?')) {
                    void api.web.withingsLogout().then(onChange)
                  }
                }}
              >
                Déconnecter
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="note">
            Pas encore branché : les pesées de la balance Withings n’arrivent pas.
          </p>
          <details className="install">
            <summary>Installation</summary>
            <p className="note">
              Crée une application sur{' '}
              <a href="https://developer.withings.com/dashboard/" target="_blank" rel="noreferrer">
                developer.withings.com
              </a>{' '}
              avec l'URL de callback <code>{view.redirect_uri}</code>, puis donne son identifiant et
              son secret à la configuration du serveur.
            </p>
          </details>
        </>
      )}
    </div>
  )
}

const dayOf = (iso: string) =>
  new Date(iso).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    timeZone: 'Europe/Paris',
  })

const sentCount = (sent: number) =>
  sent === 0 ? 'rien de nouveau' : sent === 1 ? '1 activité envoyée' : `${sent} activités envoyées`

const SENT_WORD: Record<Sent['result'], string> = {
  sent: 'envoyée',
  duplicate: 'déjà sur Strava',
  refused: 'refusée par Strava',
}

// What logging in to Yazio came to: a fixed word, never Yazio's text
const YAZIO_LOGIN: Record<YazioLoginResult, { readonly good: boolean; readonly text: string }> = {
  connected: {
    good: true,
    text: 'Yazio connecté : la première synchro prend les 90 derniers jours.',
  },
  refused: { good: false, text: 'Yazio a refusé l’email ou le mot de passe.' },
  failed: {
    good: false,
    text: 'Yazio : la connexion a échoué (voir les logs du serveur), réessaie.',
  },
}

const daysWritten = (days: number) =>
  days === 0 ? 'rien de nouveau' : days === 1 ? '1 jour mis à jour' : `${days} jours mis à jour`

function YazioCard({ view, onChange }: { view: YazioStatus; onChange: () => void }) {
  const [result, setResult] = useState<YazioLoginResult | null>(null)
  const [pending, setPending] = useState(false)
  const [relogin, setRelogin] = useState(false)
  const last = view.last
  const refused = last?._tag === 'LoggedOut' && view.logged_in
  const shown = result === null ? undefined : YAZIO_LOGIN[result]

  const login = async (form: FormData) => {
    setPending(true)
    try {
      const answer = await api.web.yazioLogin({
        email: field(form, 'email'),
        password: field(form, 'password'),
      })
      setResult(answer)
      if (answer === 'connected') {
        setRelogin(false)
        onChange()
      }
    } catch {
      setResult('failed')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="card">
      <h2>Yazio</h2>
      {shown ? (
        <p className="note">
          <span className={`status ${shown.good ? 'good' : 'bad'}`}>{shown.text}</span>
        </p>
      ) : null}
      <p>
        {view.logged_in ? (
          refused ? (
            <span className="status bad">Yazio a refusé la session : reconnecte-toi</span>
          ) : (
            <span className="status good">
              Connecté : ton journal arrive sur la page Nutrition
              {view.connected_at === null ? '' : ` depuis le ${dayOf(view.connected_at)}`}
            </span>
          )
        ) : (
          <span className="status bad">Non connecté</span>
        )}
      </p>
      <p className="note">
        Tes repas, kcal et macros notés dans Yazio, relus toutes les 30 minutes et comparés à ta
        cible du jour. Yazio n’a pas d’API publique : l’app se connecte comme son app mobile, et
        peut casser le jour où Yazio change la sienne.
      </p>
      {view.logged_in ? (
        <div className="table-wrap">
          <table>
            <tbody>
              <tr>
                <td className="muted">Session enregistrée</td>
                <td>{when(view.saved_at)}</td>
              </tr>
              <tr>
                <td className="muted">Synchro</td>
                <td>
                  {last === null
                    ? '–'
                    : last._tag === 'Synced'
                      ? `dernière le ${when(last.at)} (${daysWritten(last.days_written)})`
                      : last._tag === 'LoggedOut'
                        ? `session refusée le ${when(last.at)}`
                        : `échec le ${when(last.at)} : ${last.error.split('\n')[0] ?? ''}`}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      ) : null}
      {!view.logged_in || refused || relogin ? (
        <form
          className="stack"
          style={{ marginTop: 12 }}
          onSubmit={(event) => {
            event.preventDefault()
            void login(new FormData(event.currentTarget))
          }}
        >
          <label>
            Email Yazio
            <input name="email" type="email" autoComplete="off" required />
          </label>
          <label>
            Mot de passe Yazio
            <input name="password" type="password" autoComplete="off" required />
          </label>
          <button className="primary" type="submit" disabled={pending}>
            {pending ? 'Connexion à Yazio…' : 'Se connecter à Yazio'}
          </button>
          <p className="note muted">
            Le mot de passe part directement à Yazio et n’est jamais enregistré. Un compte créé avec
            Google ou Apple n’a pas de mot de passe : définis-en un dans l’app Yazio.
          </p>
        </form>
      ) : null}
      {view.logged_in ? (
        <div className="row" style={{ marginTop: 12 }}>
          {refused ? null : (
            <button className="secondary" onClick={() => setRelogin((v) => !v)}>
              Reconnecter
            </button>
          )}
          <button
            className="secondary"
            onClick={() => {
              if (window.confirm('Oublier la session Yazio ? Les repas déjà relus restent.')) {
                void api.web.yazioLogout().then(onChange)
              }
            }}
          >
            Déconnecter
          </button>
        </div>
      ) : null}
    </div>
  )
}

function StravaCard({ view, onChange }: { view: StravaView; onChange: () => void }) {
  const { strava: result } = Route.useSearch()
  const connected = result === undefined ? undefined : STRAVA_CONNECTED[result]
  const last = view.last
  return (
    <div className="card">
      <h2>Strava</h2>
      {connected ? (
        <p className="note">
          <span className={`status ${connected.good ? 'good' : 'bad'}`}>{connected.text}</span>
        </p>
      ) : null}
      {view.configured ? (
        <>
          <p>
            {view.connected_at === null ? (
              <span className="status bad">Non connecté</span>
            ) : last?._tag === 'LoggedOut' ? (
              <span className="status bad">Strava a refusé la session : reconnecte-toi</span>
            ) : (
              <span className="status good">
                Connecté : tes activités depuis le {dayOf(view.connected_at)} partent sur Strava
              </span>
            )}
          </p>
          <p className="note muted">
            L'app envoie à Strava chaque activité de la montre, quelques minutes après sa synchro,
            sauf la respiration et la méditation. Coupe Strava dans les applications connectées de
            Garmin Connect, sinon Garmin y envoie encore tout.
          </p>
          <div className="table-wrap">
            <table>
              <tbody>
                {view.saved_at === null ? null : (
                  <tr>
                    <td className="muted">Session enregistrée</td>
                    <td>{when(view.saved_at)}</td>
                  </tr>
                )}
                <tr>
                  <td className="muted">Envoi</td>
                  <td>
                    {last === null
                      ? '–'
                      : last._tag === 'Sent'
                        ? `dernier le ${when(last.at)} : ${sentCount(last.sent)}`
                        : `échec le ${when(last.at)} : ${last.error.split('\n')[0] ?? ''}`}
                  </td>
                </tr>
                {view.recent.map((sent) => (
                  <tr key={sent.activity_id}>
                    <td className="muted">{dayOf(sent.day)}</td>
                    <td>
                      {sent.strava_id === null ? (
                        (sent.name ?? sent.sport)
                      ) : (
                        <a
                          href={`https://www.strava.com/activities/${sent.strava_id}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {sent.name ?? sent.sport}
                        </a>
                      )}{' '}
                      <span className="muted">
                        · {SENT_WORD[sent.result]}
                        {sent.error === null ? '' : ` : ${sent.error}`}
                      </span>
                    </td>
                  </tr>
                ))}
                <tr>
                  <td className="muted">Domaine de callback</td>
                  <td>
                    <code>{view.callback_domain}</code>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <form method="get" action="/strava/connect">
              <button className="primary" type="submit">
                {view.connected_at === null ? 'Connecter Strava' : 'Reconnecter Strava'}
              </button>
            </form>
            {view.connected_at === null ? null : (
              <button
                className="secondary"
                onClick={() => {
                  if (window.confirm("Oublier la session Strava ? Plus rien n'y sera envoyé.")) {
                    void api.web.stravaLogout().then(onChange)
                  }
                }}
              >
                Déconnecter
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="note">Pas encore branché : l'app n'envoie pas tes activités sur Strava.</p>
          <details className="install">
            <summary>Installation</summary>
            <p className="note">
              Crée une application sur{' '}
              <a href="https://www.strava.com/settings/api" target="_blank" rel="noreferrer">
                strava.com/settings/api
              </a>{' '}
              avec le domaine de callback <code>{view.callback_domain}</code>, puis donne son Client
              ID et son Client Secret à la configuration du serveur.
            </p>
          </details>
        </>
      )}
    </div>
  )
}

function GarminPage() {
  const view = Route.useLoaderData()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const refresh = () => router.invalidate()
  const { session, runs, syncing, backfilling } = view
  const last = runs.find((run) => run.finished_at !== null)
  const refused = session.logged_in && last?.logged_out === true
  const [relogin, setRelogin] = useState(false)

  // While a sync runs, the page follows it
  useEffect(() => {
    if (!syncing) return
    const timer = setInterval(() => void router.invalidate(), 3000)
    return () => clearInterval(timer)
  }, [syncing, router])

  return (
    <main>
      <h1>Connexion Garmin</h1>
      <p className="sub">
        Le compte Garmin Connect dont l'app récupère les données toutes les 3 heures.
      </p>

      <div className="card">
        <h2>État</h2>
        {session.logged_in ? (
          refused ? (
            <p>
              <span className="status bad">Garmin a refusé la session</span>
              <br />
              <span className="note">
                Reconnecte-toi ci-dessous (mot de passe changé, session révoquée…).
              </span>
            </p>
          ) : (
            <p>
              <span className="status good">
                Connecté :{' '}
                {session.account?.full_name ?? session.account?.display_name ?? 'compte Garmin'}
              </span>
            </p>
          )
        ) : (
          <p>
            <span className="status bad">Non connecté</span>
          </p>
        )}
        {session.logged_in ? (
          <>
            <div className="table-wrap">
              <table>
                <tbody>
                  <tr>
                    <td className="muted">Session enregistrée</td>
                    <td>{when(session.saved_at)}</td>
                  </tr>
                  <tr>
                    <td className="muted">Jeton d'accès valable jusqu'au</td>
                    <td>
                      {when(session.expires_at)}
                      <span className="muted">
                        {' '}
                        {session.refreshable ? '(renouvelé automatiquement)' : '(non renouvelable)'}
                      </span>
                    </td>
                  </tr>
                  <tr>
                    <td className="muted">Synchro</td>
                    <td>
                      {syncing ? 'en cours…' : `dernière le ${when(last?.finished_at ?? null)}`}
                    </td>
                  </tr>
                  {backfilling ? (
                    <tr>
                      <td className="muted">Historique complet</td>
                      <td>
                        en cours, depuis la plus ancienne activité, une requête par seconde ; si
                        Garmin limite, il reprend tout seul une demi-heure plus tard
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <div className="row" style={{ marginTop: 12 }}>
              <button
                className="primary"
                disabled={busy || syncing}
                onClick={() => {
                  setBusy(true)
                  void api.web
                    .syncNow()
                    .then(() => new Promise((resolve) => setTimeout(resolve, 800)))
                    .then(refresh)
                    .finally(() => setBusy(false))
                }}
              >
                {syncing ? 'Synchro en cours…' : 'Synchroniser maintenant'}
              </button>
              <button
                className="secondary"
                disabled={busy || backfilling}
                onClick={() => {
                  setBusy(true)
                  void api.web
                    .backfill()
                    .then(() => new Promise((resolve) => setTimeout(resolve, 800)))
                    .then(refresh)
                    .finally(() => setBusy(false))
                }}
              >
                {backfilling ? 'Historique en cours…' : "Récupérer tout l'historique"}
              </button>
              <button className="secondary" onClick={() => setRelogin((v) => !v)}>
                Changer de compte
              </button>
              <button
                className="secondary"
                onClick={() => {
                  if (
                    window.confirm(
                      'Oublier la session Garmin ? Il faudra se reconnecter (avec le code reçu).'
                    )
                  ) {
                    void api.web.garminLogout().then(refresh)
                  }
                }}
              >
                Déconnecter
              </button>
            </div>
          </>
        ) : null}
        {!session.logged_in || refused || relogin ? (
          <div style={{ marginTop: 14 }}>
            <LoginForm onDone={() => void refresh()} />
          </div>
        ) : null}
      </div>

      <section className="card">
        <h2>Dernières synchros</h2>
        {runs.length === 0 ? (
          <p className="note muted">Aucune pour l'instant.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Début</th>
                  <th>Compte</th>
                  <th>Résultat</th>
                  <th className="num">Fichiers</th>
                  <th>Détail</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => (
                  <tr key={run.started_at}>
                    <td>{when(run.started_at)}</td>
                    <td>{run.account ?? '–'}</td>
                    <td>
                      {run.ok === null ? (
                        <span className="status wait">en cours</span>
                      ) : run.ok ? (
                        <span className="status good">réussie</span>
                      ) : run.logged_out ? (
                        <span className="status bad">session refusée</span>
                      ) : (
                        <span className="status bad">échec</span>
                      )}
                    </td>
                    <td className="num">{run.files_written ?? '–'}</td>
                    <td className="note">
                      {run.error ??
                        (run.warnings.length > 0
                          ? `${run.warnings.length} appel(s) en échec : ${run.warnings[0]}`
                          : '')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <div className="grid cols-2">
        <WithingsCard view={view.withings} onChange={() => void refresh()} />
        <StravaCard view={view.strava} onChange={() => void refresh()} />
        <YazioCard view={view.yazio} onChange={() => void refresh()} />
      </div>

      <details className="card install">
        <summary>Installation : comment la connexion marche</summary>
        <ol className="steps">
          <li>
            Tu entres ton email et ton mot de passe Garmin. L'app les envoie à la page de connexion
            de Garmin, comme le fait l'app mobile Garmin Connect.
          </li>
          <li>
            Si ton compte a la double authentification, Garmin t'envoie un code (email ou app) : tu
            le saisis ici. L'étape attend 10 minutes au plus.
          </li>
          <li>
            Garmin renvoie un jeton d'accès (valable environ un jour) et un jeton de renouvellement.
            Seuls ces jetons sont gardés, dans un fichier à part que seul le serveur lit, jamais
            dans la base ni dans les journaux. Le mot de passe n'est jamais stocké.
          </li>
          <li>
            Toutes les 3 heures, l'app renouvelle le jeton si besoin, télécharge les nouvelles
            activités, le sommeil, la HRV, la disponibilité, les pesées et le calendrier, puis les
            range en base, où Claude les lit. Pour ne pas attendre : « Synchroniser maintenant », ou
            demande à Claude de synchroniser.
          </li>
          <li>
            Si Garmin coupe la session, cette page le dit (et Claude aussi) : il suffit de se
            reconnecter ici.
          </li>
        </ol>
      </details>
    </main>
  )
}
