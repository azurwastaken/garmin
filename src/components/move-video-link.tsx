// An exercise's page on MoveKit's site, which plays its video. Opened by a tap only, without the
// app's address (noreferrer)
export function MoveVideoLink({ url, name }: { readonly url: string; readonly name: string }) {
  return (
    <p className="note">
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Voir la vidéo chez MoveKit : ${name}`}
      >
        Voir la vidéo chez MoveKit ↗
      </a>
    </p>
  )
}
