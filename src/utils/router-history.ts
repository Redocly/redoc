import { isRecord } from './is-record.js';

// React Router keeps these in private history state and context: `useNavigation()` throws outside
// a data router, and standalone renders `BrowserRouter` or `HashRouter`.

/** The router key of the current history entry; `default` when the entry has none (the first
 *  entry), as React Router reads it. Differs from `location.key` between a navigation's
 *  history write and the commit of its location. */
export function currentHistoryKey(): string {
  const state: unknown = window.history.state;
  return isRecord(state) && typeof state.key === 'string' ? state.key : 'default';
}
