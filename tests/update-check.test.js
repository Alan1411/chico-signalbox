import test from 'node:test';
import assert from 'node:assert/strict';
import { aptNamen, wingetNamen } from '../scripts/update-check.js';

test('Update-Listen von apt und winget werden gelesen', () => {
  assert.deepEqual(aptNamen('Listing...\ncaddy/noble 2 amd64 [upgradable from: 1]\n'), ['caddy']);
  assert.deepEqual(wingetNamen('  \r-\rName      Id       Version Verfügbar\n-----------------------------------\nGit       Git.Git  1       2\n7-Zip     7zip     1       2\n2 Aktualisierungen verfügbar.\n'), ['Git', '7-Zip']);
  assert.deepEqual(wingetNamen('Kein Update gefunden.'), []);
});
