import { sectionKeys, type Section } from './model.ts'

export type Route =
  | { mode: 'home' }
  | { mode: 'list' | 'add'; section: Section }
  | { mode: 'view'; id: string; photo?: string }
  | { mode: 'edit' | 'archive'; id: string }

// Only these paths serve the app. Missing assets and API requests keep their own 404s.
export function routeFor(pathname: string): Route | null {
  const path = pathname.replace(/\/$/, '')
  if (!path || path === '/index.html') return { mode: 'home' }
  for (const section of sectionKeys) {
    if (path === '/' + section) return { mode: 'list', section }
    if (path === '/' + section + '/new') return { mode: 'add', section }
  }
  const watch = /^\/watches\/([\w-]+)(?:\/(edit|archive)|\/photos\/([\w-]+))?$/.exec(path)
  if (!watch) return null
  const [, id, action, photo] = watch
  if (action === 'edit' || action === 'archive') return { mode: action, id }
  return { mode: 'view', id, photo }
}
