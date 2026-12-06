import { z } from 'zod';

/** Contrats de l'API REST, partagés entre le serveur (validation) et le site (typage). */

/** Entrée sans compte : un compte d'appareil est créé, avec un pseudo facultatif (sinon « Joueur-xxxxxx »). */
export const deviceSchema = z.object({ name: z.string().max(40).optional() });
export const renameSchema = z.object({ name: z.string().max(40) });
/** Suppression : le joueur retape son pseudo pour confirmer. */
export const deleteAccountSchema = z.object({ confirm: z.string().max(40) });

export interface MeUser {
  id: string;
  name: string;
  /** `device` : compte lié à cet appareil seulement. `profile` : profil glsc.fr, synchronisé entre appareils. */
  kind: 'device' | 'profile';
  /** Profil glsc.fr administrateur (validation des questions, modération). */
  admin: boolean;
  createdAt: string;
}

export interface MeResponse {
  user: MeUser | null;
  /** Profils glsc.fr : null si le service n'est pas configuré. */
  glsc: { profileUrl: string } | null;
  /** Sections ajoutées par les autres modules (progression, crédits…). */
  [extra: string]: unknown;
}

/** Erreur renvoyée par l'API : message en français pour l'écran, code stable pour le code. */
export interface ApiError {
  error: string;
  code: string;
}
