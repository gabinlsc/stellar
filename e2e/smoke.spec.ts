import { expect, test } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const VIRTUAL = /100 % virtuels.*n’ont aucune valeur.*ni un jeu-concours ni une loterie/;

test('l’accueil s’affiche sans erreur ni violation de CSP, et dit que rien n’a de valeur', async ({
  page,
}) => {
  const problems = watchPage(page);
  await page.goto('/');
  await expect(
    page.getByRole('heading', { level: 1, name: /Plus ta réponse est rare/ }),
  ).toBeVisible();
  // Sur l'accueil ET dans le pied de page.
  await expect(page.getByText(VIRTUAL)).toHaveCount(2);
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('l’API répond derrière le proxy', async ({ request }) => {
  const res = await request.get('/api/health');
  expect(res.ok()).toBe(true);
  expect(await res.json()).toMatchObject({ status: 'ok', services: { db: 'up', redis: 'up' } });
});

test('pages d’information : lisibles, accessibles, sans défilement horizontal', async ({
  page,
}) => {
  const problems = watchPage(page);
  for (const [path, title, mustSay] of [
    ['/comment-jouer', 'Comment jouer', VIRTUAL],
    ['/cgu', 'Conditions d’utilisation', VIRTUAL],
    ['/mentions-legales', 'Mentions légales', /ni une loterie, ni un jeu-concours/],
    ['/confidentialite', 'Confidentialité', /stellar_sid/],
  ] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.getByText(mustSay).first()).toBeVisible();
    expect(await audit(page), path).toEqual([]);
    await expectNoHorizontalScroll(page);
  }
  // Navigation au clavier : le lien d'évitement mène au contenu.
  await page.goto('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Aller au contenu' })).toBeFocused();
  expect(problems).toEqual([]);
});
