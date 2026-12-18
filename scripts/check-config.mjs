// Fails if the admin e-mails in firestore.rules and src/config/site.json differ.
import { readFileSync } from 'node:fs';

const site = JSON.parse(readFileSync('src/config/site.json', 'utf8'));
const rules = readFileSync('firestore.rules', 'utf8');
const line = rules.split('\n').find((l) => l.includes('// ADMIN EMAILS'));
const inRules = [...(line?.matchAll(/'([^']+)'/g) ?? [])].map((m) => m[1].toLowerCase()).sort();
const inSite = (site.adminEmails ?? []).map((e) => e.toLowerCase()).sort();
if (JSON.stringify(inRules) !== JSON.stringify(inSite)) {
  console.error(`Admin e-mails differ.\n  firestore.rules:      ${inRules.join(', ') || '(none)'}\n  src/config/site.json: ${inSite.join(', ') || '(none)'}`);
  process.exit(1);
}
console.log(`Admin e-mails match: ${inSite.join(', ')}`);
