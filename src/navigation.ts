import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { routeFor } from '../shared/routes.ts'

type Entry = {
  index: number
  from: string | null
  query: string | null
  focusId?: string
}

function readLocation() {
  const path = location.pathname.replace(/\/$/, '')
  const state: Entry = { index: 0, from: null, query: null, ...history.state }
  return { path: !path || path === '/index.html' ? '/' : path, state }
}

export function useNavigation(busy: boolean, leave: () => void) {
  const [{ path, state }, setLocation] = useState(readLocation)
  const [dirty, setDirty] = useState(false)
  const returning = useRef(false)
  const filters = useRef(new Map<number, string | null>())

  useLayoutEffect(() => {
    history.replaceState(state, '', path)
  }, [])

  function canLeave() {
    return !busy && (!dirty || window.confirm('Discard your changes?'))
  }

  // Writing history on every keystroke can exhaust WebKit's navigation limit.
  // Save before a push or reload. Back/Forward has already switched entries,
  // so keep the departing filter in memory for the return trip.
  function saveFilter() {
    if (history.state?.query !== state.query) history.replaceState(state, '')
  }
  const unload = useEffectEvent((event: BeforeUnloadEvent) => {
    if (busy || dirty) event.preventDefault()
    else saveFilter()
  })
  const pop = useEffectEvent(() => {
    const next = readLocation()
    const distance = state.index - next.state.index
    if (!distance) return
    // A traversal has already changed the address. Undo it without unmounting a dirty form.
    if (!returning.current && !canLeave()) {
      history.go(distance)
      return
    }
    if (!returning.current) leave()
    returning.current = false
    filters.current.set(state.index, state.query)
    const filter = filters.current.get(next.state.index)
    if (filter !== undefined) next.state.query = filter
    setLocation(next)
  })
  useEffect(() => {
    window.addEventListener('beforeunload', unload)
    window.addEventListener('popstate', pop)
    return () => {
      window.removeEventListener('beforeunload', unload)
      window.removeEventListener('popstate', pop)
    }
  }, [])

  function go(
    to: string,
    mode: 'push' | 'replace' | 'back' = 'push',
    query: string | null = null,
    focusId?: string,
  ) {
    leave()
    // Back links also work on a fresh tab, or when the watch has moved sections.
    if (mode === 'back' && state.from === to) {
      returning.current = true
      history.back()
      return
    }
    const push = mode === 'push' && path !== to
    const next: Entry = push
      ? { index: state.index + 1, from: path, query, focusId }
      : { ...state, query }
    filters.current.delete(next.index)
    if (push) {
      saveFilter()
      history.pushState(next, '', to)
    } else history.replaceState(next, '', to)
    setLocation({ path: to, state: next })
  }

  function link(href: string, mode: 'push' | 'back' = 'push', returnFocusId?: string) {
    return {
      href,
      'aria-disabled': busy || undefined,
      onClick(event: MouseEvent<HTMLAnchorElement>) {
        if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
        event.preventDefault()
        if (!busy) go(href, mode, null, returnFocusId ?? event.currentTarget.id)
      },
    }
  }

  // Keep the filter local to this history entry and out of requests and copied links.
  function setQuery(query: string | null) {
    setLocation({ path, state: { ...state, query } })
  }

  return { route: routeFor(path)!, path, ...state, go, link, setQuery, setDirty, canLeave }
}
