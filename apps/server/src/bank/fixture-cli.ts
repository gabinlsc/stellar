import { writeFixtureBank } from './fixture';

/** Développement et tests de bout en bout : `tsx src/bank/fixture-cli.ts <dossier> [nombre]`. */
const [dir, count] = process.argv.slice(2);
if (!dir) {
  console.error('usage : fixture-cli <dossier> [nombre de questions]');
  process.exit(1);
}
const file = await writeFixtureBank(dir, count ? Number(count) : 200);
console.log(`banque d’essai écrite : ${file}`);
