'use client';

import { Rocket as RocketIcon, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { enterOnDevice } from '@/lib/api';
import { toastError } from '@/lib/toast';
import { shipOf } from '@/lib/ship';
import { Rocket } from './Rocket';
import { useStellar } from './StellarProvider';

/** Carte d'embarquement : sans compte en un clic, ou avec le profil glsc.fr. */
export function HomeHero() {
  const { me, setMe } = useStellar();
  const [busy, setBusy] = useState(false);
  if (!me) return <div className="card h-56 animate-pulse" aria-busy="true" />;
  const user = me.user;
  return (
    <section className="card flex flex-col gap-4 p-5" aria-labelledby="h-t">
      <div className="flex items-center gap-3">
        <Rocket className="h-14 w-14 animate-float" skin={shipOf(me).skin} />
        <h2 id="h-t" className="text-2xl">
          {user ? `Salut ${user.name} !` : 'Prêt au décollage ?'}
        </h2>
      </div>
      {user ? (
        <>
          <p>Ton carnet de bord est prêt. La partie du jour t’attend.</p>
          <Link className="btn btn-banana w-full" href="/jouer">
            <RocketIcon className="h-5 w-5" strokeWidth={3} aria-hidden />
            Jouer la partie du jour
          </Link>
        </>
      ) : (
        <>
          <p>
            Pas besoin de compte : ta progression reste sur cet appareil. Avec ton profil glsc.fr,
            elle te suit partout et tu entres dans les classements.
          </p>
          <button
            className="btn btn-banana w-full"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              enterOnDevice()
                .then(setMe)
                .catch(toastError)
                .finally(() => setBusy(false));
            }}
          >
            <RocketIcon className="h-5 w-5" strokeWidth={3} aria-hidden />
            Embarquer sans compte
          </button>
          {me.glsc && (
            <a className="btn w-full" href={me.glsc.profileUrl}>
              <UserRound className="h-4 w-4" strokeWidth={3} aria-hidden />
              Me connecter avec mon profil glsc.fr
            </a>
          )}
        </>
      )}
    </section>
  );
}
