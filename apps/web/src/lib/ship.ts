import { DEFAULT_SKIN, type ShipInfo } from '@stellar/shared';
import type { Me } from './api';

/** Vaisseau équipé, lu dans la section `ship` de /me (vaisseau classique par défaut). */
export function shipOf(me: Me | null): ShipInfo {
  const ship = me?.ship as ShipInfo | undefined;
  return ship ?? { credits: 0, skin: DEFAULT_SKIN };
}
