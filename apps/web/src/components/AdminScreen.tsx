'use client';

import type {
  AdminBatch,
  AdminBatchPage,
  AdminOverview,
  AdminQuestion,
  ModerationItem,
} from '@stellar/shared';
import { THEMES } from '@stellar/shared';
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

  if (!me) return <div aria-busy="true" />;
  if (!isAdmin) {
    return (
      <section className="stack" role="status">
        <h2>Réservé à l’administration</h2>
        <p>Cette page n’est accessible qu’avec un profil glsc.fr administrateur.</p>
      </section>
    );
  }
  return (
    <div className="stack">
      {overview?.alert && (
        <p className="event-result" role="alert">
          Plus que {overview.stockDays} jour{overview.stockDays > 1 ? 's' : ''} de questions
          validées : valide un nouveau lot.
        </p>
      )}
      <div role="tablist" aria-label="Administration" className="switch">
        {(
          [
            ['batches', 'Lots de questions'],
            ['moderation', `Modération${overview ? ` (${overview.pending.unknown})` : ''}`],
          ] as const
        ).map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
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
  if (!overview) return <div aria-busy="true" />;
  if (open) return <BatchReview batch={open} onClose={() => (setOpen(null), reload())} />;
  const decide = (b: string, status: AdminBatch['status']) =>
    adminDecideBatch(b, status)
      .then(() => {
        toast(`Lot ${b} : ${STATUS[status].toLowerCase()}.`, 'ok');
        reload();
      })
      .catch(toastError);
  return (
    <section className="stack" aria-labelledby="batches">
      <h2 id="batches">Lots ({overview.stockDays} jours de questions validées)</h2>
      {overview.batches.length === 0 && (
        <p>Aucun lot importé : la banque est chargée au démarrage du serveur depuis BANK_DIR.</p>
      )}
      <ul className="admin-list">
        {overview.batches.map((b) => (
          <li key={b.batch} className="sheet stack">
            <p className="row">
              <span className="big">{b.batch}</span>
              <span className="muted">{STATUS[b.status]}</span>
            </p>
            <p className="muted">
              {formatInt(b.questions)} questions, {b.themes} thèmes · {b.difficulty.easy} grand
              public, {b.difficulty.medium} un peu pointues, {b.difficulty.hard} pointues
              {b.excluded > 0 && ` · ${b.excluded} écartée${b.excluded > 1 ? 's' : ''}`} · importé
              le {formatDateTime(b.importedAt)}
            </p>
            <div className="row">
              <button className="btn" onClick={() => setOpen(b.batch)}>
                Relire
                <span className="sr-only"> le lot {b.batch}</span>
              </button>
              {b.status !== 'approved' && (
                <button className="btn btn-go" onClick={() => void decide(b.batch, 'approved')}>
                  Valider
                  <span className="sr-only"> le lot {b.batch}</span>
                </button>
              )}
              {b.status !== 'rejected' && (
                <button className="btn" onClick={() => void decide(b.batch, 'rejected')}>
                  Refuser
                  <span className="sr-only"> le lot {b.batch}</span>
                </button>
              )}
              {b.status !== 'pending' && (
                <button className="btn" onClick={() => void decide(b.batch, 'pending')}>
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
    <section className="stack" aria-labelledby="review">
      <div className="row">
        <h2 id="review" className="grow">
          Relecture du {batch}
          {data && ` (page ${data.page} sur ${data.pages})`}
        </h2>
        <button className="btn" onClick={onClose}>
          Retour aux lots
        </button>
      </div>
      {!data && <div aria-busy="true" />}
      {data?.questions.map((q) => (
        <article key={q.id} className="sheet stack" aria-labelledby={`q-${q.id}`}>
          <p className="muted">
            {q.id} · {THEMES[q.theme] ?? q.theme} · {DIFFICULTY[q.difficulty]}
            {q.lastUsed && ` · jouée le ${q.lastUsed}`}
            {q.excluded && ', écartée'}
          </p>
          <h3 id={`q-${q.id}`}>{q.prompt}</h3>
          <ul className="answers" aria-label="Bonnes réponses">
            {q.answers.map((a, i) => (
              <li
                key={`${a.id}-${i}`}
                data-moderated={a.moderated}
                title={a.variants.length ? `Aussi : ${a.variants.join(', ')}` : undefined}
              >
                {a.label}
                {!a.moderated && ` · ${(a.share * 100).toFixed(1)} %`}
              </li>
            ))}
          </ul>
          <p>
            <strong>Anecdote : </strong>
            {q.anecdote}
          </p>
          <p className="muted">
            Source :{' '}
            <a href={q.source.url} target="_blank" rel="noopener noreferrer">
              {q.source.title}
            </a>
          </p>
          <button
            className="btn"
            onClick={() => {
              adminExclude(q.id, !q.excluded).then(replace).catch(toastError);
            }}
          >
            {q.excluded ? 'Réintégrer' : 'Écarter'}
            <span className="sr-only"> la question {q.id}</span>
          </button>
        </article>
      ))}
      {data && data.pages > 1 && (
        <nav aria-label="Pages du lot" className="row">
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
    <section className="stack" aria-labelledby="moderation">
      <div className="row">
        <h2 id="moderation" className="grow">
          Réponses inconnues
        </h2>
        <a className="btn" href={ADMIN_EXPORT_URL}>
          Exporter les décisions
        </a>
      </div>
      <p className="muted">
        Les contestations passent en tête. Une réponse acceptée compte pour tout le monde, et les
        manches du jour et de la veille sont créditées après coup. Pense à reporter les décisions
        dans le dépôt de la banque.
      </p>
      {!items && <div aria-busy="true" />}
      {items?.length === 0 && <p>Rien à relire. Bravo !</p>}
      <ul className="admin-list">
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
    <li className="sheet stack">
      <p className="muted">
        {item.questionId} · {item.prompt}
      </p>
      <p className="row">
        <span className="big">« {item.samples.join(' », « ')} »</span>
        {item.contested > 0 && <span className="danger">contestée ×{item.contested}</span>}
      </p>
      <p className="muted">
        {item.players} joueur{item.players > 1 ? 's' : ''}, {item.attempts} essai
        {item.attempts > 1 ? 's' : ''} · dernier le {formatDateTime(item.lastAt)}
      </p>
      <div className="row row-end">
        <label className="stacked" htmlFor={`label-${id}`}>
          Libellé de la nouvelle réponse
          <input
            id={`label-${id}`}
            className="field"
            value={label}
            maxLength={60}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <button
          className="btn btn-go"
          disabled={busy || !label.trim()}
          onClick={() =>
            run(
              adminDecide({ ...item, decision: 'accept', answerId: null, label: label.trim() }),
              `« ${label.trim()} » acceptée`,
            )
          }
        >
          Accepter
          <span className="sr-only"> comme nouvelle réponse</span>
        </button>
        <button
          className="btn"
          disabled={busy}
          onClick={() =>
            run(adminDecide({ ...item, decision: 'reject' }), `« ${item.samples[0]} » refusée`)
          }
        >
          Refuser
        </button>
      </div>
      {question ? (
        <div className="row row-end">
          <label className="stacked" htmlFor={`attach-${id}`}>
            Autre écriture de
            <select
              id={`attach-${id}`}
              className="field"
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
          className="btn"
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
