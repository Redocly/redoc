import { useEffect } from 'react';
import { atom, useSetAtom } from 'jotai';
import { useHref } from 'react-router';

export const routerRootHrefAtom = atom('');

/** The href of the router root without its trailing slash; a router path appended to it is a full href. */
export function useRouterRootHref(): string {
  const rootHref = useHref('/');
  return rootHref.endsWith('/') ? rootHref.slice(0, -1) : rootHref;
}

export function useRouterRootHrefTracker(): void {
  const rootHref = useRouterRootHref();
  const setRouterRootHref = useSetAtom(routerRootHrefAtom);

  useEffect(() => {
    setRouterRootHref(rootHref);
  }, [rootHref, setRouterRootHref]);
}
