import { EXIDX } from './exercise-catalog.js'
import { t } from './i18n.js'

// The catalogue itself lives in exercise-catalog.js: it does NOT need the i18n
// layer, so it can be loaded outside Vite (Node, scripts, another process).
// This file stays as the façade the app imports, so every existing import
// keeps working exactly as before.
export * from './exercise-catalog.js'

// An id that resolves to nothing — a plan file built against a different exercise dataset,
// a custom exercise deleted on another device before the sync arrived — still has to
// render. A placeholder keeps it visible (and removable) instead of taking the whole view
// down on the first `ex.n`.
export const exOr = id => EXIDX[id] ||
  { id, n: t('Unknown exercise'), bp: '', tg: '', eq: '', sm: [], st: [], missing: true }
