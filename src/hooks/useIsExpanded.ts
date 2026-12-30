import { useMemo } from 'react';
import { useAtomValue } from 'jotai';
import { useLocation } from 'react-router';

import { routeIndexAtom } from '../jotai/routes.js';
import { resolveShownRoute } from '../utils/routing.js';
import { tryDecodeURIComponent } from '../utils/string.js';
import { normalizePath } from '../utils/url.js';

function computeIsExpandedFromPathname(id: string, pathname: string): boolean {
  const decodedPathname = tryDecodeURIComponent(normalizePath(pathname));
  const normalizedId = normalizePath(id);
  const idsToCheck = [normalizedId, tryDecodeURIComponent(normalizedId)];

  return idsToCheck.some((idToCheck) => {
    return (
      decodedPathname === idToCheck ||
      decodedPathname.endsWith(idToCheck) ||
      decodedPathname.includes(idToCheck + '/')
    );
  });
}

export function useIsExpanded(id: string): boolean {
  const location = useLocation();
  const routeIndex = useAtomValue(routeIndexAtom);
  return useMemo(
    () =>
      computeIsExpandedFromPathname(
        id,
        resolveShownRoute(routeIndex, location.pathname)?.path ?? location.pathname,
      ),
    [id, routeIndex, location.pathname],
  );
}
