#!/usr/bin/env node
/**
 * Test de charge de STELLAR : la ruée de minuit et des duels en temps réel.
 *
 *   node tools/load/run.mjs [--players 2000] [--ramp 10] [--duelists 200] [--url http://127.0.0.1:3001]
 *
 * Chaque pilote virtuel a sa propre adresse (en-tête X-Forwarded-For, le serveur fait confiance au proxy) :
 *  1. entre sans compte (POST /api/auth/device), puis charge sa journée (GET /api/me, GET /api/day) ;
 *  2. joue la manche 1 en entier : 7 questions, une réponse chacune après un temps de réflexion, l'événement spatial
 *     s'il y en a un ;
 *  3. consulte le classement du jour.
 * Les arrivées sont étalées sur --ramp secondes (minuit : tout le monde arrive presque en même temps).
 * En parallèle, --duelists pilotes connectés à un profil glsc.fr (service de profils factice des tests,
 * e2e/profiles-stub.mjs, PROFILES_URL=http://127.0.0.1:3399) se connectent en Socket.IO, cherchent un adversaire au hasard et jouent le duel
 * en entier en suivant les vues poussées par le serveur.
 *
 * Mesure : latence de chaque requête HTTP par route (p50, p95, p99, max), erreurs, durée des duels.
 * À lancer contre une pile locale de test (banque d'essai), JAMAIS contre la production.
 */
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';

const require = createRequire(new URL('../../apps/server/package.json', import.meta.url));
const { io } = require('socket.io-client');

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(' ')
    .split('--')
    .filter(Boolean)
    .map((a) => a.trim().split(/\s+/)),
);
const URL_ = args.url ?? 'http://127.0.0.1:3001';
const PLAYERS = Number(args.players ?? 2000);
const RAMP_S = Number(args.ramp ?? 10);
const DUELISTS = Number(args.duelists ?? 200);
const ORIGIN = args.origin ?? 'http://localhost:8080';
const ANSWERS = ['Astronaute', 'Comète', 'Étoile', 'Galaxie', 'Fusée', 'Planète', 'Lune', 'Soleil'];

const timings = new Map();
const errors = new Map();
const note = (route, ms) => {
  if (!timings.has(route)) timings.set(route, []);
  timings.get(route).push(ms);
};
const fail = (what) => errors.set(what, (errors.get(what) ?? 0) + 1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);

let ipSeq = 0;
class Pilot {
  constructor() {
    const n = ipSeq++;
    this.ip = `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
    this.jar = new Map();
  }
  get cookie() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  }
  async req(method, path, body, route = `${method} ${path.replace(/[0-9a-f-]{36}/g, ':id')}`) {
    const t0 = performance.now();
    let res;
    try {
      res = await fetch(URL_ + path, {
        method,
        headers: {
          'x-forwarded-for': this.ip,
          origin: ORIGIN,
          ...(this.cookie ? { cookie: this.cookie } : {}),
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (err) {
      fail(`${route} : ${err.cause?.code ?? err.message}`);
      throw err;
    }
    const text = await res.text();
    note(route, performance.now() - t0);
    const set = res.headers.getSetCookie?.() ?? [];
    for (const c of set) {
      const [kv = ''] = c.split(';');
      const eq = kv.indexOf('=');
      if (eq > 0) {
        const value = kv.slice(eq + 1);
        if (value) this.jar.set(kv.slice(0, eq), value);
        else this.jar.delete(kv.slice(0, eq));
      }
    }
    if (res.status >= 400) {
      fail(`${route} → ${res.status}`);
      const e = new Error(`${route} ${res.status} ${text.slice(0, 120)}`);
      e.status = res.status;
      throw e;
    }
    return text ? JSON.parse(text) : null;
  }
}

/** Un joueur de minuit : entrée, journée, une manche complète, classement. */
async function midnightPlayer(i, done) {
  await sleep((i / PLAYERS) * RAMP_S * 1000);
  const p = new Pilot();
  const t0 = performance.now();
  try {
    await p.req('POST', '/api/auth/device', {});
    await p.req('GET', '/api/me');
    const day = await p.req('GET', '/api/day');
    if (!day.ready) throw new Error('journée non prête');
    let v = await p.req('POST', '/api/play', { round: 1 });
    for (let guard = 0; guard < 80 && !v.finished; guard++) {
      if (v.event) {
        await sleep(rand(500, 1500));
        v = await p.req('POST', `/api/play/${v.playId}/event`, {
          choice: v.event.choices ? 0 : true,
        });
      } else if (v.current) {
        await sleep(rand(1500, 5000));
        const r = await p.req('POST', `/api/play/${v.playId}/answer`, {
          text: ANSWERS[Math.floor(Math.random() * ANSWERS.length)],
        });
        v = r.play;
        if ((r.result?.verdict ?? r.verdict) === 'refused') {
          await sleep(500);
          const pv = await p.req('POST', `/api/play/${v.playId}/pass`);
          v = pv.play ?? pv;
        }
      } else {
        await sleep(rand(300, 1200));
        v = await p.req('POST', `/api/play/${v.playId}/next`);
      }
    }
    if (!v.finished) throw new Error('manche non finie');
    await p.req('GET', '/api/leaderboard?period=day');
    note('manche complète (s)', (performance.now() - t0) / 1000);
    done.ok++;
  } catch (err) {
    done.ko++;
    if (!err.status) fail(`joueur : ${err.message.slice(0, 80)}`);
  }
}

/** Un duelliste : socket temps réel, appariement au hasard, réponses au fil des vues poussées. */
async function duelist(i, stats) {
  await sleep(rand(0, RAMP_S * 1000));
  const p = new Pilot();
  // Les duels sont réservés aux profils glsc.fr : cookie du service de profils factice (e2e/profiles-stub.mjs).
  p.jar.set('glsc_sid', `e2e_${(0xd0e1000000000000n + BigInt(i)).toString(16)}_Duel${i}`);
  try {
    await p.req('GET', '/api/me');
  } catch {
    stats.ko++;
    return;
  }
  const socket = io(URL_, {
    path: '/ws/socket.io/',
    transports: ['websocket'],
    extraHeaders: { cookie: p.cookie, origin: ORIGIN, 'x-forwarded-for': p.ip },
    reconnection: false,
  });
  await new Promise((resolve) => {
    let duelId = null;
    let matchedAt = 0;
    const answered = new Set();
    const finish = (ok) => {
      socket.close();
      if (ok) stats.ok++;
      else stats.ko++;
      resolve();
    };
    const timeout = setTimeout(() => {
      fail('duel : pas fini en 4 minutes');
      finish(false);
    }, 240_000);
    const onView = (d) => {
      if (!d || (duelId && d.id !== duelId)) return;
      duelId = d.id;
      if (d.status !== 'waiting' && !matchedAt) {
        matchedAt = performance.now();
        stats.matched++;
      }
      if (d.status === 'finished' || d.status === 'cancelled') {
        clearTimeout(timeout);
        if (matchedAt) note('duel complet (s)', (performance.now() - matchedAt) / 1000);
        finish(d.status === 'finished');
        return;
      }
      if (d.status === 'asking' && d.question && !answered.has(d.position)) {
        answered.add(d.position);
        const pos = d.position;
        setTimeout(
          () => {
            p.req('POST', `/api/duels/${d.id}/answer`, {
              text: ANSWERS[Math.floor(Math.random() * ANSWERS.length)],
            }).catch(() => answered.delete(pos));
          },
          (d.startsInMs ?? 0) + rand(800, 4000),
        );
      }
    };
    socket.on('duel', onView);
    socket.on('connect_error', (e) => {
      fail(`socket : ${e.message}`);
      clearTimeout(timeout);
      finish(false);
    });
    socket.on('connect', () => {
      stats.connected++;
      p.req('POST', '/api/duels/random', {})
        .then(onView)
        .catch(() => {
          clearTimeout(timeout);
          finish(false);
        });
    });
  });
}

const pct = (xs, q) => xs[Math.min(xs.length - 1, Math.floor(q * xs.length))];
const fmt = (n) => (n >= 100 ? n.toFixed(0) : n.toFixed(1));

const started = performance.now();
const done = { ok: 0, ko: 0 };
const duels = { ok: 0, ko: 0, connected: 0, matched: 0 };
console.log(
  `Charge : ${PLAYERS} joueurs sur ${RAMP_S} s, ${DUELISTS} duellistes, contre ${URL_} (${new Date().toISOString()})`,
);
const progress = setInterval(() => {
  const s = ((performance.now() - started) / 1000).toFixed(0);
  console.log(
    `  ${s} s : manches ${done.ok} finies / ${done.ko} en échec · duels ${duels.ok} finis (${duels.matched} appariés)`,
  );
}, 10_000);
await Promise.all([
  ...Array.from({ length: PLAYERS }, (_, i) => midnightPlayer(i, done)),
  ...Array.from({ length: DUELISTS }, (_, i) => duelist(i, duels)),
]);
clearInterval(progress);

const total = (performance.now() - started) / 1000;
let requests = 0;
console.log(`\nTerminé en ${total.toFixed(0)} s.`);
console.log(`Manches : ${done.ok} finies, ${done.ko} en échec, sur ${PLAYERS}.`);
console.log(
  `Duels : ${duels.connected} sockets connectées, ${duels.matched} appariées, ${duels.ok} pilotes au bout du duel, ${duels.ko} en échec.`,
);
console.log('\nLatence par route (ms)          n      p50     p95     p99     max');
for (const [route, xs] of [...timings.entries()].sort()) {
  xs.sort((a, b) => a - b);
  const unit = route.endsWith('(s)');
  if (!unit) requests += xs.length;
  console.log(
    `${route.padEnd(30)} ${String(xs.length).padStart(6)} ${[0.5, 0.95, 0.99]
      .map((q) => fmt(pct(xs, q)).padStart(8))
      .join('')} ${fmt(xs[xs.length - 1]).padStart(8)}`,
  );
}
const all = [...timings.entries()].filter(([r]) => !r.endsWith('(s)')).flatMap(([, xs]) => xs);
all.sort((a, b) => a - b);
console.log(
  `${'TOUTES LES REQUÊTES'.padEnd(30)} ${String(all.length).padStart(6)} ${[0.5, 0.95, 0.99]
    .map((q) => fmt(pct(all, q)).padStart(8))
    .join('')} ${fmt(all[all.length - 1]).padStart(8)}`,
);
console.log(`Débit moyen : ${(requests / total).toFixed(0)} requêtes/s.`);
if (errors.size) {
  console.log('\nErreurs :');
  for (const [k, v] of errors) console.log(`  ${v} × ${k}`);
} else console.log('\nAucune erreur.');
process.exit(done.ko || duels.ko ? 1 : 0);
