import { expect, test, type Browser, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

async function asProfile(browser: Browser, pid: string, name: string): Promise<Page> {
  const ctx = await browser.newContext({
    ...test.info().project.use,
    baseURL: 'http://localhost:8080',
  });
  await ctx.addCookies([
    { name: 'glsc_sid', value: `e2e_${pid}_${name}`, domain: 'localhost', path: '/' },
  ]);
  return ctx.newPage();
}

test('duel à deux navigateurs : défi par lien, réponses dévoilées, reprise après rechargement, abandon', async ({
  page,
  browser,
}) => {
  const problems = watchPage(page);
  // Compte d'appareil : les duels demandent un profil glsc.fr.
  await page.goto('/jouer');
  await page.getByRole('button', { name: 'Embarquer sans compte' }).click();
  await page.goto('/duel');
  await expect(page.getByRole('heading', { name: 'Réservé aux profils glsc.fr' })).toBeVisible();
  expect(await audit(page)).toEqual([]);

  const phone = test.info().project.name === 'telephone';
  const a = await asProfile(browser, phone ? 'c1c1c1c1c1c1c1c1' : 'e1e1e1e1e1e1e1e1', 'Orion');
  const b = await asProfile(browser, phone ? 'c2c2c2c2c2c2c2c2' : 'e2e2e2e2e2e2e2e2', 'Lyra');
  const aProblems = watchPage(a);
  const bProblems = watchPage(b);

  await a.goto('/duel');
  await expect(a.getByText('Temps réel connecté')).toBeVisible();
  expect(await audit(a)).toEqual([]);
  await a.getByRole('button', { name: 'Défier un ami' }).click();
  await expect(
    a.getByRole('heading', { name: 'Défi envoyé : en attente de ton ami' }),
  ).toBeVisible();
  const code = (await a.locator('code').textContent())!.trim();
  expect(code).toMatch(/^[A-Z2-9]{6}$/);
  expect(await audit(a)).toEqual([]);
  await expectNoHorizontalScroll(a);

  await b.goto(`/duel?code=${code}`);
  await expect(b.getByRole('heading', { name: 'On te défie !' })).toBeVisible();
  await b.getByRole('button', { name: 'Accepter le défi' }).click();

  // Les deux voient le compte à rebours, puis la question 1 (le temps réel prévient le créateur).
  await expect(a.getByRole('heading', { name: 'Contre Lyra !' })).toBeVisible();
  await expect(a.getByRole('textbox', { name: 'Ta réponse' })).toBeVisible({ timeout: 8_000 });
  await expect(b.getByRole('textbox', { name: 'Ta réponse' })).toBeVisible({ timeout: 8_000 });
  expect(await audit(b)).toEqual([]);
  await expectNoHorizontalScroll(b);

  await a.getByRole('textbox', { name: 'Ta réponse' }).fill('Comète');
  await a.getByRole('button', { name: 'Valider' }).click();
  await expect(a.getByText(/Comète : bien vu ! On attend/)).toBeVisible();
  // Lyra voit qu'Orion a terminé, jamais sa réponse.
  await expect(b.getByText('A terminé la question')).toBeVisible();
  await expect(b.getByText('Comète', { exact: true })).toHaveCount(0);

  // Lyra recharge la page en pleine question : le duel reprend où il en était.
  await b.reload();
  await expect(b.getByRole('textbox', { name: 'Ta réponse' })).toBeVisible();
  await b.getByRole('button', { name: 'Passer' }).click();

  // Dévoilement immédiat chez les deux.
  await expect(a.getByRole('heading', { name: 'Question 1 sur 7' })).toBeVisible();
  await expect(b.getByText('Comète', { exact: true })).toBeVisible();
  expect(await audit(b)).toEqual([]);

  // Question 2 : Lyra abandonne.
  await expect(b.getByRole('textbox', { name: 'Ta réponse' })).toBeVisible({ timeout: 10_000 });
  b.once('dialog', (d) => void d.accept());
  await b.getByRole('button', { name: 'Abandonner' }).click();
  await expect(b.getByRole('heading', { name: 'Défaite…' })).toBeVisible();
  await expect(a.getByRole('heading', { name: 'Victoire !' })).toBeVisible();
  await expect(a.getByText('Lyra a abandonné.')).toBeVisible();
  expect(await audit(a)).toEqual([]);
  await expectNoHorizontalScroll(a);

  await a.getByRole('button', { name: 'Nouveau duel' }).click();
  await expect(a.getByRole('heading', { name: 'Mes derniers duels' })).toBeVisible();
  await expect(a.getByText('contre Lyra')).toBeVisible();

  expect([...problems, ...aProblems, ...bProblems]).toEqual([]);
});
