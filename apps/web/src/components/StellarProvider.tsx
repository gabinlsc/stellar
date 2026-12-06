'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { fetchMe, type Me } from '@/lib/api';

interface StellarState {
  /** null tant que /me n'a pas répondu. */
  me: Me | null;
  /** /me injoignable (serveur arrêté, réseau coupé). */
  offline: boolean;
  setMe: (me: Me) => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<StellarState | null>(null);

/** Rafraîchissement du compte (profil glsc.fr connecté ailleurs, etc.) tant que l'onglet est visible. */
const POLL_MS = 60_000;

export function StellarProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [offline, setOffline] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setMe(await fetchMe());
      setOffline(false);
    } catch {
      setOffline(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, POLL_MS);
    const onVis = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [refresh]);

  const value = useMemo(() => ({ me, offline, setMe, refresh }), [me, offline, refresh]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStellar(): StellarState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useStellar hors de StellarProvider');
  return c;
}
