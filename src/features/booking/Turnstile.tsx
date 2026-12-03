import { useEffect, useRef } from 'react';
import { env } from '@/shared/lib/env';

interface TurnstileApi {
  render: (el: HTMLElement, opts: { sitekey: string; callback: (token: string) => void; 'expired-callback': () => void }) => string;
  remove: (id: string) => void;
}
declare global {
  interface Window { turnstile?: TurnstileApi }
}

/** Captcha (Cloudflare Turnstile). Só aparece se VITE_TURNSTILE_SITE_KEY estiver definido. */
export function Turnstile({ onToken }: { onToken: (token: string | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const siteKey = env.VITE_TURNSTILE_SITE_KEY;

  useEffect(() => {
    if (!siteKey || !ref.current) return;
    const el = ref.current;
    let widgetId: string | null = null;
    const mount = () => {
      if (!window.turnstile) return;
      widgetId = window.turnstile.render(el, { sitekey: siteKey, callback: (t) => onToken(t), 'expired-callback': () => onToken(null) });
    };
    if (window.turnstile) {
      mount();
    } else {
      const s = document.createElement('script');
      s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      s.async = true;
      s.onload = mount;
      document.head.appendChild(s);
    }
    return () => { if (widgetId && window.turnstile) window.turnstile.remove(widgetId); };
  }, [siteKey, onToken]);

  return siteKey ? <div ref={ref} /> : null;
}
