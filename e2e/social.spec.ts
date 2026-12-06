import { expect, test, type Browser, type Page } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

/** Profil glsc.fr factice propre au projet (ordinateur, téléphone) : les deux partagent la base. */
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

test('le hangar montre crédits, quêtes, vaisseaux, succès et collection', async ({ page }) => {
  const problems = watchPage(page);
  await page.goto('/hangar');
  await expect(page.getByRole('heading', { level: 1, name: 'Hangar' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ton hangar t’attend' })).toBeVisible();

  await page.goto('/jouer');
  await page.getByRole('button', { name: 'Embarquer sans compte' }).click();
  await expect(page.getByRole('button', { name: 'Décoller la manche 1' })).toBeVisible();
  await page.goto('/hangar');
  await expect(page.getByRole('heading', { name: '0 crédit' })).toBeVisible();
  await expect(page.getByText(/aucun lot|aucun prix/i).first()).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Quêtes du jour' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Succès \(0 sur \d+\)$/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /^Collection \(0 sur \d+\)$/ })).toBeVisible();
  await expect(page.getByText('À bord')).toBeVisible();
  await expect(page.getByRole('button', { name: /Ouvrir un coffre/ })).toBeDisabled();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);
  expect(problems).toEqual([]);
});

test('classement : ligue créée par un profil, rejointe avec son code par un autre', async ({
  page,
  browser,
}) => {
  const problems = watchPage(page);
  // Sans compte : le classement s'affiche, sans ligues.
  await page.goto('/classement');
  await expect(page.getByRole('heading', { level: 1, name: 'Classement' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Semaine' })).toBeVisible();
  await page.getByRole('button', { name: 'Mois' }).click();
  await expect(page.getByRole('button', { name: 'Mois' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Saisons passées' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Mes ligues' })).toHaveCount(0);
  expect(await audit(page)).toEqual([]);

  const phone = test.info().project.name === 'telephone';
  const owner = await asProfile(browser, phone ? 'a1a1a1a1a1a1a1a1' : 'b1b1b1b1b1b1b1b1', 'Vega');
  const ownerProblems = watchPage(owner);
  await owner.goto('/classement');
  await expect(owner.getByRole('heading', { name: 'Mes ligues' })).toBeVisible();
  await owner.getByRole('textbox', { name: 'Créer une ligue' }).fill('Les Comètes');
  await owner.getByRole('button', { name: 'Créer' }).click();
  const toastText = owner.getByText(/Ligue créée : code [A-Z2-9]{6}/);
  await expect(toastText).toBeVisible();
  const code = /code ([A-Z2-9]{6})/.exec((await toastText.textContent())!)![1]!;
  await expect(owner.getByRole('button', { name: 'Les Comètes', exact: true })).toBeVisible();
  await expect(owner.getByText('1 membre')).toBeVisible();
  expect(await audit(owner)).toEqual([]);
  await expectNoHorizontalScroll(owner);

  const friend = await asProfile(browser, phone ? 'a2a2a2a2a2a2a2a2' : 'b2b2b2b2b2b2b2b2', 'Rigel');
  const friendProblems = watchPage(friend);
  await friend.goto('/classement');
  await friend.getByRole('textbox', { name: 'Rejoindre avec un code' }).fill(code.toLowerCase());
  await friend.getByRole('button', { name: 'Rejoindre' }).click();
  await expect(friend.getByText('Bienvenue dans Les Comètes')).toBeVisible();
  await expect(friend.getByText('2 membres')).toBeVisible();
  await friend.getByRole('combobox', { name: 'Ligue' }).selectOption({ label: 'Les Comètes' });
  await expect(friend.getByText(/ligue Les Comètes/)).toBeVisible();
  expect(await audit(friend)).toEqual([]);

  await friend.getByRole('button', { name: 'Quitter Les Comètes' }).click();
  await expect(friend.getByText('Tu as quitté Les Comètes')).toBeVisible();
  await expect(friend.getByRole('button', { name: 'Les Comètes', exact: true })).toHaveCount(0);

  expect([...problems, ...ownerProblems, ...friendProblems]).toEqual([]);
});
