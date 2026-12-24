import { Option } from 'effect'
import { AsyncResult } from 'effect/reactivity'
import type { View } from 'effect/ui'
import type { Html } from 'effect/ui/html'

// How a page or a home section of the life parts shows its query, as children of its own element:
// « Chargement… » before its first read, its own sentence when that read fails, else the view of
// what was read. Every write has its page's data read again: when that fails, what was read before
// stays (and what is being typed in it), under one line that says so. The line keeps its place
// when it says nothing, so the view's components keep theirs.
export const lastRead = <M, A, E, C extends View.Children<M>>(
  h: Html.H<M>,
  result: AsyncResult.AsyncResult<A, E>,
  failed: string,
  view: (value: A) => C
) =>
  Option.match(AsyncResult.value(result), {
    onNone: () => [
      AsyncResult.isFailure(result)
        ? h.p.attr('role', 'alert').children(failed)
        : h.p.class('muted').children('Chargement…'),
    ],
    onSome: (value) => [
      AsyncResult.isFailure(result) &&
        h.p
          .class('error')
          .attr('role', 'alert')
          .children('Pas à jour : la dernière lecture a échoué.'),
      ...view(value),
    ],
  })
