import { expect, test } from '@playwright/test';
import { audit, expectNoHorizontalScroll, watchPage } from './helpers';

const uniq = () => Math.random().toString(36).slice(2, 8);

test('sans compte : embarquer, carnet de bord, pseudo, export, suppression', async ({ page }) => {
  const problems = watchPage(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Embarquer sans compte' }).click();
  const hello = page.getByRole('heading', { name: /^Salut Joueur-[0-9a-f]{6} !$/ });
  await expect(hello).toBeVisible();

  // La session survit au rechargement.
  await page.reload();
  await expect(hello).toBeVisible();

  await page.getByRole('button', { name: /Mon carnet de bord/ }).click();
  const panel = page.getByRole('dialog', { name: 'Mon carnet de bord' });
  await expect(panel.getByText(/Compte de cet appareil/)).toBeVisible();
  expect(await audit(page)).toEqual([]);
  await expectNoHorizontalScroll(page);

  // Pseudo réservé à un profil glsc.fr : refusé. Pseudo libre : accepté.
  await panel.getByLabel('Pseudo').fill('Reservenom');
  await panel.getByRole('button', { name: 'Changer de pseudo' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /appartient à un profil/ })).toBeVisible();
  const name = `Astro${uniq()}`;
  await panel.getByLabel('Pseudo').fill(name);
  await panel.getByRole('button', { name: 'Changer de pseudo' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Pseudo modifié.' })).toBeVisible();

  // Export : un fichier JSON avec le compte.
  const download = page.waitForEvent('download');
  await panel.getByRole('link', { name: 'Télécharger mes données' }).click();
  const file = await (await download).path();
  const { readFileSync } = await import('node:fs');
  const data = JSON.parse(readFileSync(file, 'utf8')) as { account: { display_name: string } };
  expect(data.account.display_name).toBe(name);

  // Suppression confirmée par le pseudo.
  await panel.getByRole('button', { name: 'Supprimer mon compte' }).click();
  const confirm = panel.getByRole('button', { name: 'Supprimer définitivement' });
  await expect(confirm).toBeDisabled();
  await panel.getByLabel('Ton pseudo').fill(name);
  await confirm.click();
  await expect(page.getByRole('status').filter({ hasText: 'Compte supprimé' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Embarquer sans compte' })).toBeVisible();

  // Échap ferme la fenêtre.
  await page.getByRole('button', { name: 'Embarquer sans compte' }).click();
  await page.getByRole('button', { name: /Mon carnet de bord/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('profil glsc.fr : reconnu automatiquement, pseudo du profil', async ({ page, context }) => {
  const problems = watchPage(page);
  const pid = Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join(
    '',
  );
  const name = `Prof${uniq()}`;
  await context.addCookies([
    { name: 'glsc_sid', value: `e2e_${pid}_${name}`, domain: 'localhost', path: '/' },
  ]);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: `Salut ${name} !` })).toBeVisible();
  await page.getByRole('button', { name: `Mon carnet de bord (${name})` }).click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByText(/^Profil glsc\.fr/)).toBeVisible();
  await expect(panel.getByLabel('Pseudo')).toHaveCount(0);
  expect(await audit(page)).toEqual([]);
  expect(problems).toEqual([]);
});
