'use client';

import Link from 'next/link';
import { useState } from 'react';
import { enterOnDevice } from '@/lib/api';
import { toastError } from '@/lib/toast';
import { useStellar } from './StellarProvider';

/** Le pupitre de départ : sans compte en un clic, ou avec le profil glsc.fr. */
export function HomeHero() {
  const { me, setMe } = useStellar();
  const [busy, setBusy] = useState(false);
  if (!me) return <div className="start" aria-busy="true" />;
  const user = me.user;
  if (user) {
    return (
      <section className="start" aria-labelledby="h-t">
        <h2 id="h-t">Salut {user.name} !</h2>
        <Link className="btn btn-go btn-big" href="/jouer">
          Jouer la partie du jour
        </Link>
      </section>
    );
  }
  return (
    <section className="start" aria-label="Embarquer">
      <button
        className="btn btn-go btn-big"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          enterOnDevice()
            .then(setMe)
            .catch(toastError)
            .finally(() => setBusy(false));
        }}
      >
        Embarquer sans compte
      </button>
      {me.glsc && (
        <a className="btn" href={me.glsc.profileUrl}>
          Me connecter avec mon profil glsc.fr
        </a>
      )}
      <p className="muted">
        Sans compte, ta progression reste sur cet appareil. Avec ton profil, elle te suit partout et
        tu entres au classement.
      </p>
    </section>
  );
}
