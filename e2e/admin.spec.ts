import { expect, test, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const ADMIN = 'adadadadadadadad';

/** Joue la première question de la manche 1 avec un mot inconnu, la passe, puis conteste. */
async function contestFirst(page: Page, word: string) {
  await page.goto('/jouer');
  await page.getByRole('button', { name: 'Embarquer sans compte' }).click();
  await page.getByRole('button', { name: 'Décoller la manche 1' }).click();
  const box = page.getByRole('textbox', { name: 'Ta réponse' });
  await box.fill(word);
  await box.press('Enter');
  await expect(page.getByText(/Pas dans notre liste/)).toBeVisible();
  await page.getByRole('button', { name: 'Passer' }).click();
  await expect(page.getByText(`Ta réponse « ${word} » n’a pas été reconnue`)).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await page.getByRole('button', { name: 'Je conteste la question 1' }).click();
  await expect(
    page.getByText('Contestation envoyée : un administrateur va la relire.'),
  ).toBeVisible();
}

test('« Je conteste », puis l’administrateur accepte : la manche est créditée', async ({
  page,
  browser,
}) => {
  const problems = watchPage(page);
  // Mot propre à chaque appareil simulé : les deux projets (ordinateur, téléphone) partagent la base.
  const word = `Quasi-étoile ${test.info().project.name}`;
  await contestFirst(page, word);

  // L'administrateur (autre navigateur, profil glsc.fr) voit la contestation en tête et l'accepte.
  const ctx = await browser.newContext({
    ...test.info().project.use,
    baseURL: 'http://localhost:8080',
  });
  await ctx.addCookies([
    { name: 'glsc_sid', value: `e2e_${ADMIN}_Gabin`, domain: 'localhost', path: '/' },
  ]);
  const admin = await ctx.newPage();
  const adminProblems = watchPage(admin);
  await admin.goto('/admin');
  await expect(admin.getByRole('heading', { level: 1, name: 'Administration' })).toBeVisible();
  await expect(admin.getByRole('link', { name: 'Administration' })).toBeVisible();
  await expect(admin.getByRole('heading', { name: /^Lots \(/ })).toBeVisible();
  expect(await audit(admin)).toEqual([]);
  await expectNoHorizontalScroll(admin);
  await admin.getByRole('button', { name: 'Relire le lot lot-900' }).click();
  await expect(admin.getByRole('list', { name: 'Bonnes réponses' }).first()).toContainText(
    'Comète',
  );
  expect(await audit(admin)).toEqual([]);
  await admin.getByRole('button', { name: 'Retour aux lots' }).click();

  await admin.getByRole('tab', { name: /Modération/ }).click();
  const row = admin.getByRole('listitem').filter({ hasText: `« ${word} »` });
  await expect(row.getByText(/contestée ×1/)).toBeVisible();
  expect(await audit(admin)).toEqual([]);
  await expectNoHorizontalScroll(admin);
  await row.getByRole('textbox', { name: 'Libellé de la nouvelle réponse' }).fill('Quasi-étoile');
  await row.getByRole('button', { name: 'Accepter comme nouvelle réponse' }).click();
  await expect(
    admin.getByText(/« Quasi-étoile » acceptée · 1 manche\(s\) créditée\(s\)/),
  ).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(adminProblems).toEqual([]);
  await ctx.close();

  // Côté joueur : la question compte désormais.
  await page.reload();
  await page.getByRole('button', { name: 'Reprendre la manche 1' }).click();
  await expect(page.getByRole('heading', { name: /^Quasi-étoile/ })).toBeVisible();
  await expect(page.getByText('Contestation acceptée : ta réponse compte.')).toBeVisible();
  expect(problems).toEqual([]);
});

test('administration : refusée à un joueur sans profil administrateur', async ({ page }) => {
  await page.goto('/jouer');
  await page.getByRole('button', { name: 'Embarquer sans compte' }).click();
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: 'Réservé à l’administration' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Administration' })).toHaveCount(0);
});
