import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';

import { trackRouterLocation } from '../utils/url-channel.js';

/** Announces router-driven hash changes to `useUrlHash` subscribers. Mounted once at the docs
 *  root as the single `useLocation()` subscriber for hashes. */
export function useRouterHashBridge(): void {
  const location = useLocation();
  const [tracker] = useState(() => trackRouterLocation(location));

  useEffect(() => tracker.listen(), [tracker]);
  useEffect(() => tracker.announce(location), [tracker, location]);
}
