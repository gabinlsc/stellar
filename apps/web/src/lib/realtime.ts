'use client';

import { REALTIME_PATH, type DuelView } from '@stellar/shared';
import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';

/**
 * Temps réel du duel : reçoit la vue poussée par le serveur à chaque changement. À chaque (re)connexion, `onConnect`
 * permet de relire l'état (rien n'est perdu pendant une coupure : le serveur reste la seule vérité).
 */
export function useDuelFeed(
  enabled: boolean,
  onDuel: (d: DuelView) => void,
  onConnect: () => void,
): boolean {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const socket = io({ path: REALTIME_PATH, transports: ['websocket', 'polling'] });
    socket.on('connect', () => {
      setConnected(true);
      onConnect();
    });
    socket.on('disconnect', () => setConnected(false));
    socket.on('duel', onDuel);
    return () => {
      socket.close();
      setConnected(false);
    };
    // Les rappels sont stables (useCallback) : on ne se reconnecte qu’au changement d’`enabled`.
  }, [enabled]);
  return connected;
}
