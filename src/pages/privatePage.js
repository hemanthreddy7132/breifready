import { useEffect } from 'react';

/** Marks a token page as private: page title, robots noindex, no referrer. */
export function usePrivatePage(title) {
  useEffect(() => {
    document.title = `${title} · BriefReady`;
    const metas = [
      ['robots', 'noindex, nofollow, noarchive'],
      ['referrer', 'no-referrer'],
    ].map(([name, content]) => {
      const m = document.createElement('meta');
      m.name = name;
      m.content = content;
      document.head.appendChild(m);
      return m;
    });
    return () => metas.forEach((m) => m.remove());
  }, [title]);
}
