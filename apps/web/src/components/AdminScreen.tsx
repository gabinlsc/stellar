'use client';

import type {
  AdminBatch,
  AdminBatchPage,
  AdminOverview,
  AdminQuestion,
  ModerationItem,
} from '@stellar/shared';
import { THEMES } from '@stellar/shared';
import { AlertTriangle, Check, Download, Eye, EyeOff, Flag, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  ADMIN_EXPORT_URL,
  adminBatch,
  adminDecide,
  adminDecideBatch,
  adminExclude,
  adminOverview,
  adminQueue,
  adminQuestion,
} from '@/lib/api';
import { formatDateTime, formatInt } from '@/lib/format';
import { toast, toastError } from '@/lib/toast';
import { useStellar } from './StellarProvider';

const STATUS: Record<AdminBatch['status'], string> = {
  pending: 'En attente',
  approved: 'Validé',
  rejected: 'Refusé',
};
const DIFFICULTY = ['', 'Grand public', 'Un peu pointu', 'Pointu'];

/** Administration : validation des lots de questions et modération des réponses inconnues. */
export function AdminScreen() {
  const { me } = useStellar();
  const [tab, setTab] = useState<'batches' | 'moderation'>('batches');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const reload = useCallback(() => {
    adminOverview().then(setOverview).catch(toastError);
  }, []);
  const isAdmin = !!me?.user?.admin;
  useEffect(() => {
    if (isAdmin) reload();
  }, [isAdmin, reload]);

  if (!me) return <div className="card h-40 animate-pulse" aria-busy="true" />;
  if (!isAdmin) {
    return (
      <section className="card p-5" role="status">
        <h2 className="text-2xl">Réservé à l’administration</h2>
        <p>Cette page n’est accessible qu’avec un profil glsc.fr administrateur.</p>
      </section>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {overview?.alert && (
        <p className="card-sm flex items-center gap-2 bg-coral p-3 font-bold" role="alert">
          <AlertTriangle className="h-5 w-5 shrink-0" strokeWidth={3} aria-hidden />
          Plus que {overview.stockDays} jour{overview.stockDays > 1 ? 's' : ''} de questions
          validées : valide un nouveau lot.
        </p>
      )}
      <div role="tablist" aria-label="Administration" className="flex flex-wrap gap-2">
        {(
          [
            ['batches', 'Lots de questions'],
            ['moderation', `Modération${overview ? ` (${overview.pending.unknown})` : ''}`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            className={`btn ${tab === id ? 'btn-banana' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {tab === 'batches' ? (
          <Batches overview={overview} reload={reload} />
        ) : (
          <Moderation reload={reload} />
        )}
      </div>
    </div>
  );
}

function Batches({ overview, reload }: { overview: AdminOverview | null; reload: () => void }) {
  const [open, setOpen] = useState<string | null>(null);
  if (!overview) return <div className="card h-40 animate-pulse" aria-busy="true" />;
  if (open) return <BatchReview batch={open} onClose={() => (setOpen(null), reload())} />;
  const decide = (b: string, status: AdminBatch['status']) =>
    adminDecideBatch(b, status)
      .then(() => {
        toast(`Lot ${b} : ${STATUS[status].toLowerCase()}.`, 'ok');
        reload();
      })
      .catch(toastError);
  return (
    <section className="card flex flex-col gap-3 p-4" aria-labelledby="batches">
      <h2 id="batches" className="text-2xl">
        Lots ({overview.stockDays} jours de questions validées)
      </h2>
      {overview.batches.length === 0 && (
        <p>Aucun lot importé : la banque est chargée au démarrage du serveur depuis BANK_DIR.</p>
      )}
      <ul className="flex flex-col gap-3">
        {overview.batches.map((b) => (
          <li key={b.batch} className="card-sm flex flex-col gap-2 p-3">
            <p className="flex flex-wrap items-center gap-2">
              <span className="font-display text-xl font-bold">{b.batch}</span>
              <span className="rounded-full border-3 border-ink bg-white px-2 text-sm font-bold">
                {STATUS[b.status]}
              </span>
            </p>
            <p className="text-sm">
              {formatInt(b.questions)} questions, {b.themes} thèmes · {b.difficulty.easy} grand
              public, {b.difficulty.medium} un peu pointues, {b.difficulty.hard} pointues
              {b.excluded > 0 && ` · ${b.excluded} écartée${b.excluded > 1 ? 's' : ''}`} · importé
              le {formatDateTime(b.importedAt)}
            </p>
            <div className="flex flex-wrap gap-2">
              <button className="btn !min-h-9 !py-1 text-sm" onClick={() => setOpen(b.batch)}>
                <Eye className="h-4 w-4" strokeWidth={3} aria-hidden /> Relire
                <span className="sr-only"> le lot {b.batch}</span>
              </button>
              {b.status !== 'approved' && (
                <button
                  className="btn btn-banana !min-h-9 !py-1 text-sm"
                  onClick={() => void decide(b.batch, 'approved')}
                >
                  <Check className="h-4 w-4" strokeWidth={3} aria-hidden /> Valider
                  <span className="sr-only"> le lot {b.batch}</span>
                </button>
              )}
              {b.status !== 'rejected' && (
                <button
                  className="btn !min-h-9 !py-1 text-sm"
                  onClick={() => void decide(b.batch, 'rejected')}
                >
                  <X className="h-4 w-4" strokeWidth={3} aria-hidden /> Refuser
                  <span className="sr-only"> le lot {b.batch}</span>
                </button>
              )}
              {b.status !== 'pending' && (
                <button
                  className="btn !min-h-9 !py-1 text-sm"
                  onClick={() => void decide(b.batch, 'pending')}
                >
                  Remettre en attente<span className="sr-only"> le lot {b.batch}</span>
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function BatchReview({ batch, onClose }: { batch: string; onClose: () => void }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<AdminBatchPage | null>(null);
  useEffect(() => {
    adminBatch(batch, page).then(setData).catch(toastError);
  }, [batch, page]);
  const replace = (q: AdminQuestion) =>
    setData((d) => (d ? { ...d, questions: d.questions.map((x) => (x.id === q.id ? q : x)) } : d));
  return (
    <section className="flex flex-col gap-3" aria-labelledby="review">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="review" className="mr-auto text-2xl">
          Relecture du {batch}
          {data && ` (page ${data.page} sur ${data.pages})`}
        </h2>
        <button className="btn" onClick={onClose}>
          Retour aux lots
        </button>
      </div>
      {!data && <div className="card h-40 animate-pulse" aria-busy="true" />}
      {data?.questions.map((q) => (
        <article key={q.id} className="card flex flex-col gap-2 p-4" aria-labelledby={`q-${q.id}`}>
          <p className="text-sm font-bold">
            {q.id} · {THEMES[q.theme] ?? q.theme} · {DIFFICULTY[q.difficulty]}
            {q.lastUsed && ` · jouée le ${q.lastUsed}`}
            {q.excluded && ' · ÉCARTÉE'}
          </p>
          <h3 id={`q-${q.id}`} className="text-xl">
            {q.prompt}
          </h3>
          <ul className="flex flex-wrap gap-1.5" aria-label="Bonnes réponses">
            {q.answers.map((a, i) => (
              <li
                key={`${a.id}-${i}`}
                className={`rounded-full border-2 border-ink px-2 text-sm ${a.moderated ? 'bg-mint' : 'bg-white'}`}
                title={a.variants.length ? `Aussi : ${a.variants.join(', ')}` : undefined}
              >
                {a.label}
                {!a.moderated && ` · ${(a.share * 100).toFixed(1)} %`}
              </li>
            ))}
          </ul>
          <p>
            <span className="font-bold">Anecdote : </span>
            {q.anecdote}
          </p>
          <p className="text-sm">
            Source :{' '}
            <a className="underline" href={q.source.url} target="_blank" rel="noopener noreferrer">
              {q.source.title}
            </a>
          </p>
          <button
            className="btn !min-h-9 self-start !py-1 text-sm"
            onClick={() => {
              adminExclude(q.id, !q.excluded).then(replace).catch(toastError);
            }}
          >
            {q.excluded ? (
              <Eye className="h-4 w-4" strokeWidth={3} aria-hidden />
            ) : (
              <EyeOff className="h-4 w-4" strokeWidth={3} aria-hidden />
            )}
            {q.excluded ? 'Réintégrer' : 'Écarter'}
            <span className="sr-only"> la question {q.id}</span>
          </button>
        </article>
      ))}
      {data && data.pages > 1 && (
        <nav aria-label="Pages du lot" className="flex gap-2">
          <button className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>
            Page précédente
          </button>
          <button className="btn" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>
            Page suivante
          </button>
        </nav>
      )}
    </section>
  );
}

function Moderation({ reload }: { reload: () => void }) {
  const [items, setItems] = useState<ModerationItem[] | null>(null);
  const load = useCallback(() => {
    adminQueue().then(setItems).catch(toastError);
  }, []);
  useEffect(load, [load]);
  const done = (msg: string) => {
    toast(msg, 'ok');
    load();
    reload();
  };
  return (
    <section className="card flex flex-col gap-3 p-4" aria-labelledby="moderation">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="moderation" className="mr-auto text-2xl">
          Réponses inconnues
        </h2>
        <a className="btn !min-h-9 !py-1 text-sm" href={ADMIN_EXPORT_URL}>
          <Download className="h-4 w-4" strokeWidth={3} aria-hidden /> Exporter les décisions
        </a>
      </div>
      <p className="text-sm">
        Les contestations passent en tête. Une réponse acceptée compte pour tout le monde, et les
        manches du jour et de la veille sont créditées après coup. Pense à reporter les décisions
        dans le dépôt de la banque.
      </p>
      {!items && <div className="h-24 animate-pulse" aria-busy="true" />}
      {items?.length === 0 && <p className="font-bold">Rien à relire. Bravo !</p>}
      <ul className="flex flex-col gap-3">
        {items?.map((it) => (
          <ModerationRow key={`${it.questionId}:${it.key}`} item={it} onDone={done} />
        ))}
      </ul>
    </section>
  );
}

function ModerationRow({ item, onDone }: { item: ModerationItem; onDone: (m: string) => void }) {
  const [label, setLabel] = useState(item.samples[0] ?? item.key);
  const [question, setQuestion] = useState<AdminQuestion | null>(null);
  const [attach, setAttach] = useState('');
  const [busy, setBusy] = useState(false);
  const id = `${item.questionId}-${item.key}`;
  const run = (p: Promise<{ credited: number }>, what: string) => {
    setBusy(true);
    p.then((r) => onDone(`${what}${r.credited ? ` · ${r.credited} manche(s) créditée(s)` : ''}.`))
      .catch(toastError)
      .finally(() => setBusy(false));
  };
  return (
    <li className="card-sm flex flex-col gap-2 p-3">
      <p className="text-sm font-bold">
        {item.questionId} · {item.prompt}
      </p>
      <p className="flex flex-wrap items-center gap-2">
        <span className="font-display text-xl font-bold">« {item.samples.join(' », « ')} »</span>
        {item.contested > 0 && (
          <span className="flex items-center gap-1 rounded-full border-3 border-ink bg-coral px-2 text-sm font-bold">
            <Flag className="h-3.5 w-3.5" strokeWidth={3} aria-hidden /> contestée ×{item.contested}
          </span>
        )}
      </p>
      <p className="text-sm">
        {item.players} joueur{item.players > 1 ? 's' : ''}, {item.attempts} essai
        {item.attempts > 1 ? 's' : ''} · dernier le {formatDateTime(item.lastAt)}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col text-sm font-bold" htmlFor={`label-${id}`}>
          Libellé de la nouvelle réponse
          <input
            id={`label-${id}`}
            className="min-h-11 rounded-xl border-3 border-ink bg-white px-2 font-normal"
            value={label}
            maxLength={60}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <button
          className="btn btn-banana"
          disabled={busy || !label.trim()}
          onClick={() =>
            run(
              adminDecide({ ...item, decision: 'accept', answerId: null, label: label.trim() }),
              `« ${label.trim()} » acceptée`,
            )
          }
        >
          <Check className="h-4 w-4" strokeWidth={3} aria-hidden /> Accepter
          <span className="sr-only"> comme nouvelle réponse</span>
        </button>
        <button
          className="btn"
          disabled={busy}
          onClick={() =>
            run(adminDecide({ ...item, decision: 'reject' }), `« ${item.samples[0]} » refusée`)
          }
        >
          <X className="h-4 w-4" strokeWidth={3} aria-hidden /> Refuser
        </button>
      </div>
      {question ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col text-sm font-bold" htmlFor={`attach-${id}`}>
            Autre écriture de
            <select
              id={`attach-${id}`}
              className="min-h-11 rounded-xl border-3 border-ink bg-white px-2 font-normal"
              value={attach}
              onChange={(e) => setAttach(e.target.value)}
            >
              <option value="">Choisir une réponse…</option>
              {question.answers
                .filter((a) => !a.moderated)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
            </select>
          </label>
          <button
            className="btn"
            disabled={busy || !attach}
            onClick={() =>
              run(
                adminDecide({ ...item, decision: 'accept', answerId: attach }),
                'Écriture rattachée',
              )
            }
          >
            Rattacher
          </button>
        </div>
      ) : (
        <button
          className="btn !min-h-9 self-start !py-1 text-sm"
          onClick={() => {
            adminQuestion(item.questionId).then(setQuestion).catch(toastError);
          }}
        >
          C’est une autre écriture d’une réponse existante…
        </button>
      )}
    </li>
  );
}
