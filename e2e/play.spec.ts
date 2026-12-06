import { expect, test } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

test('une manche complète : bonne réponse, refus sans pénalité, passer, bilan, manche suivante', async ({
  page,
}, testInfo) => {
  // Une réponse rare différente par appareil : les deux projets jouent la même journée, et une réponse déjà donnée
  // devient moins rare (le cap de l'événement ne serait plus atteint).
  const rare = testInfo.project.name === 'telephone' ? 'Sonde' : 'Hubble';
  const problems = watchPage(page);
  await page.goto('/jouer');
  await page.getByRole('button', { name: 'Embarquer sans compte' }).click();
  await expect(page.getByRole('heading', { name: /^Partie du / })).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await page.getByRole('button', { name: 'Décoller la manche 1' }).click();

  // Question 1 : la question s'affiche avec son chrono ; aucune réponse n'est dans la page.
  await expect(page.getByText('Manche 1 · Question 1 sur 7')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: /\[Test\] Cite un mot de l’espace/ }),
  ).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Temps restant' })).toBeVisible();
  expect(await page.content()).not.toMatch(/Astéroïde|Constellation/);
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);

  const box = page.getByRole('textbox', { name: 'Ta réponse' });
  await expect(box).toBeFocused();
  await box.fill('trou noir supermassif');
  await box.press('Enter');
  await expect(page.getByText(/Pas dans notre liste\. Essaie encore \(5 essais\)/)).toBeVisible();
  await box.fill('comete');
  await page.getByRole('button', { name: 'Valider' }).click();
  await expect(page.getByRole('heading', { name: /^Comète/ })).toBeVisible();
  await expect(page.getByText(/Le savais-tu \?/)).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);

  // Question 2 : bonne réponse ; questions 3 à 7 : passées.
  await page.getByRole('button', { name: 'Question suivante' }).click();
  await expect(page.getByText('Manche 1 · Question 2 sur 7')).toBeVisible();
  await page.getByRole('textbox', { name: 'Ta réponse' }).fill(rare);
  await page.getByRole('textbox', { name: 'Ta réponse' }).press('Enter');
  await expect(page.getByRole('heading', { name: new RegExp(`^${rare}`) })).toContainText(
    'Rareté : Supernova',
  );

  // Assez de points : un événement spatial survient avant la question 3 (la banque d'essai a toujours la première
  // option juste).
  await page.getByRole('button', { name: 'Question suivante' }).click();
  await expect(page.getByText(/Événement : .+ !/)).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  await page.locator('section[aria-labelledby="event"] .grid button').first().click();
  await expect(page.getByText('Événement réussi : ta fusée prend un bon élan !')).toBeVisible();

  for (let n = 3; n <= 7; n++) {
    await page.getByRole('button', { name: 'Question suivante' }).click();
    await expect(page.getByText(`Manche 1 · Question ${n} sur 7`)).toBeVisible();
    await page.getByRole('button', { name: 'Passer' }).click();
    if (n < 7) await expect(page.getByRole('heading', { name: 'Pas de réponse' })).toBeVisible();
  }

  // Bilan.
  await expect(
    page.getByRole('heading', { name: 'Manche 1 terminée : 2 réponses sur 7' }),
  ).toBeVisible();
  await expect(page.getByText(/Zone atteinte : /)).toBeVisible();
  // Gains de la manche (crédits, premier succès) et partage de la grille.
  await expect(page.getByRole('list', { name: 'Gains' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Partager' })).toBeVisible();
  await expect(
    page.getByText(/Estimation : la rareté de tes réponses est recalculée cette nuit/),
  ).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);

  // Retour : la manche 1 est terminée, la 2 s'ouvre, et la 1 ne se rejoue pas.
  await page.getByRole('button', { name: 'Retour aux manches' }).click();
  await expect(page.getByText('Terminée')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Décoller la manche 2' })).toBeVisible();
  await expect(page.getByRole('button', { name: /la manche 1$/ })).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('reprise : une manche quittée en cours reprend là où elle en était', async ({ page }) => {
  await page.goto('/jouer');
  await page.getByRole('button', { name: 'Embarquer sans compte' }).click();
  await page.getByRole('button', { name: 'Décoller la manche 1' }).click();
  await page.getByRole('textbox', { name: 'Ta réponse' }).fill('Saturne');
  await page.getByRole('textbox', { name: 'Ta réponse' }).press('Enter');
  await expect(page.getByRole('heading', { name: /^Saturne/ })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Reprendre la manche 1' }).click();
  await expect(page.getByRole('heading', { name: /^Saturne/ })).toBeVisible();
  await page.getByRole('button', { name: 'Question suivante' }).click();
  await expect(page.getByText('Manche 1 · Question 2 sur 7')).toBeVisible();
});
