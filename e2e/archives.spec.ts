import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

/** Veille, heure de Paris (AAAA-MM-JJ). */
function yesterday(): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

const DAY = yesterday();

/** Une partie « d'hier » composée directement en base (les tests démarrent sur une base vide, le jour même). */
test.beforeAll(() => {
  const sql = `
    INSERT INTO daily_rounds (day, round, position, question_id)
    SELECT '${DAY}', (i - 1) / 7 + 1, (i - 1) % 7 + 1, id
    FROM (SELECT id, row_number() OVER (ORDER BY id DESC) AS i FROM questions
          WHERE last_used IS NULL AND NOT retired) q
    WHERE i <= 21
    ON CONFLICT DO NOTHING;
    UPDATE questions SET last_used = '${DAY}'
    WHERE id IN (SELECT question_id FROM daily_rounds WHERE day = '${DAY}');`;
  execFileSync('psql', [process.env.E2E_DATABASE_URL!, '-qc', sql]);
});

test('archives publiques : liste, partie d’hier, manche rejouée hors classement', async ({
  page,
}) => {
  const problems = watchPage(page);
  await page.goto('/archives');
  await expect(page.getByRole('heading', { level: 1, name: 'Archives' })).toBeVisible();
  const link = page.locator(`a[href="/archives/${DAY}"]`);
  await expect(link).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);

  await link.click();
  await expect(page.getByRole('heading', { name: 'Manche 1' })).toBeVisible();
  await expect(page.getByText('Les plus données :').first()).toBeVisible();
  await expect(page.getByText(/^Source : /).first()).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);

  // Rejouer sans compte : on embarque sur l'appareil d'office.
  await page.getByRole('button', { name: 'Rejouer la manche 2' }).click();
  const box = page.getByRole('textbox', { name: 'Ta réponse' });
  await expect(box).toBeVisible();
  for (let n = 1; n <= 7; n++) {
    await expect(box).toBeVisible();
    await page.getByRole('button', { name: 'Passer' }).click();
    if (n < 7) await page.getByRole('button', { name: 'Question suivante' }).click();
  }
  await expect(page.getByText(/Hors classement : partie des archives/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Partager' })).toHaveCount(0);
  expect(await audit(page)).toEqual([]);
  await page.getByRole('button', { name: 'Retour aux archives' }).click();
  await expect(page.getByRole('heading', { name: 'Manche 1' })).toBeVisible();

  // Le jour même : fermé.
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());
  await page.goto(`/archives/${today}`);
  await expect(page.getByText('Les archives d’un jour ouvrent après minuit.')).toBeVisible();
  expect(problems).toEqual([]);
});

test('mode sans fin : questions des archives, vies, fin de partie', async ({ page }) => {
  const problems = watchPage(page);
  await page.goto('/sans-fin');
  await expect(page.getByRole('heading', { name: 'Jusqu’où iras-tu ?' })).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await page.getByRole('button', { name: 'Commencer' }).click();
  const box = page.getByRole('textbox', { name: 'Ta réponse' });
  await expect(box).toBeVisible();
  await box.fill('Comète');
  await box.press('Enter');
  await expect(page.getByRole('heading', { name: 'Comète !' })).toBeVisible();
  await expect(page.getByText('1 bonne réponse')).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Question suivante' }).click();
    await page.getByRole('button', { name: 'Passer' }).click();
    await expect(page.getByText('Une vie en moins.')).toBeVisible();
  }
  await expect(page.getByText(/Partie terminée : \d+ points/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rejouer' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('application installable : manifeste, icônes et service worker', async ({ page, request }) => {
  const manifest = await request.get('/manifest.webmanifest');
  expect(manifest.ok()).toBe(true);
  const m = (await manifest.json()) as {
    display: string;
    icons: { src: string; purpose?: string }[];
  };
  expect(m.display).toBe('standalone');
  expect(m.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  for (const i of m.icons) expect((await request.get(i.src)).ok()).toBe(true);

  await page.goto('/');
  await expect
    .poll(() => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())))
    .toBe(true);
  expect((await request.get('/hors-ligne')).ok()).toBe(true);
});
