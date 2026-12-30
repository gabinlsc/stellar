'use client';

import { useState } from 'react';
import { EXPORT_URL, deleteAccount, logout, rename } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { closePanel } from '@/lib/panels';
import { toast, toastError } from '@/lib/toast';
import { useStellar } from './StellarProvider';

export function AccountPanel() {
  const { me, setMe, refresh } = useStellar();
  const [name, setName] = useState(me?.user?.name ?? '');
  const [del, setDel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const user = me?.user;
  if (!user) return null;

  const wrap = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <p className="muted">
        {user.kind === 'profile' ? 'Profil glsc.fr' : 'Compte de cet appareil'}, créé le{' '}
        {formatDateTime(user.createdAt)}
      </p>

      {user.kind === 'device' ? (
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            void wrap(async () => {
              setMe(await rename(name));
              toast('Pseudo modifié.', 'ok');
            });
          }}
        >
          <label>
            Pseudo
            <input
              className="field"
              value={name}
              maxLength={16}
              onChange={(e) => setName(e.target.value)}
              autoComplete="nickname"
            />
          </label>
          <button className="btn" disabled={busy || name.trim() === user.name}>
            Changer de pseudo
          </button>
        </form>
      ) : (
        <p className="big">{user.name}</p>
      )}

      {me.glsc && (
        <a
          href={me.glsc.profileUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-go"
        >
          {user.kind === 'profile' ? 'Mon profil glsc.fr' : 'Me connecter avec mon profil glsc.fr'}
        </a>
      )}
      {user.kind === 'device' && (
        <p className="muted">
          Ce compte n’existe que dans ce navigateur. Une fois déconnecté, tu ne pourras plus le
          retrouver. Connecte ton profil glsc.fr pour garder ta progression sur tous tes appareils.
        </p>
      )}

      <section aria-labelledby="a-data" className="stack">
        <h3 id="a-data">Mes données</h3>
        <div className="row">
          <a className="btn" href={EXPORT_URL} download>
            Télécharger mes données
          </a>
          <button
            className="btn"
            disabled={busy}
            onClick={() =>
              void wrap(async () => {
                await logout();
                closePanel();
                await refresh();
              })
            }
          >
            Se déconnecter
          </button>
        </div>
        {del === null ? (
          <button className="link danger" onClick={() => setDel('')}>
            Supprimer mon compte
          </button>
        ) : (
          <form
            className="stack danger-zone"
            onSubmit={(e) => {
              e.preventDefault();
              void wrap(async () => {
                await deleteAccount(del);
                closePanel();
                toast('Compte supprimé. À bientôt !', 'ok');
                await refresh();
              });
            }}
          >
            <p>
              Tout est effacé : progression, réponses, crédits, collection. C’est définitif. Tape
              ton pseudo (<strong>{user.name}</strong>) pour confirmer.
            </p>
            <label className="sr-only" htmlFor="a-del">
              Ton pseudo
            </label>
            <input
              id="a-del"
              className="field"
              value={del}
              onChange={(e) => setDel(e.target.value)}
              autoComplete="off"
            />
            <div className="row">
              <button className="btn btn-danger" disabled={busy || del.trim() !== user.name}>
                Supprimer définitivement
              </button>
              <button type="button" className="btn" onClick={() => setDel(null)}>
                Annuler
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
