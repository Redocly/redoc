import { useEffect, useRef } from 'react';

import { loadRedoc, type RedocRoot } from './redoc';

type RedocStandaloneProps = {
  spec: string | object;
  /** The URL of the download link, when it differs from `spec`. */
  downloadUrl?: string;
  basePath: string;
  onSettled?: () => void;
};

const scrollYOffset = () =>
  document.querySelector('nav.demo-nav')?.getBoundingClientRect().height ?? 0;

export default function RedocStandalone({
  spec,
  downloadUrl,
  basePath,
  onSettled,
}: RedocStandaloneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const onSettledRef = useRef(onSettled);

  useEffect(() => {
    onSettledRef.current = onSettled;
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const container = document.createElement('div');
    host.appendChild(container);

    const observer = new MutationObserver(() => {
      if (container.childElementCount > 0) {
        observer.disconnect();
        onSettledRef.current?.();
      }
    });
    observer.observe(container, { childList: true });

    let root: RedocRoot | undefined;
    const abort = new AbortController();

    loadRedoc()
      .then((redoc) => {
        if (abort.signal.aborted) return;
        root = redoc.init(
          spec,
          {
            router: 'history',
            basePath,
            sanitize: true,
            hideLoading: true,
            scrollYOffset,
            ...(downloadUrl ? { downloadUrls: [downloadUrl] } : {}),
          },
          container,
        );
      })
      .catch((err: unknown) => {
        if (abort.signal.aborted) return;
        observer.disconnect();
        container.textContent = 'Failed to load API docs: ' + (err as Error).message;
        onSettledRef.current?.();
      });

    return () => {
      abort.abort();
      observer.disconnect();
      root?.unmount();
      if (container.parentNode === host) host.removeChild(container);
    };
  }, [spec, downloadUrl, basePath]);

  return <div ref={hostRef} />;
}
