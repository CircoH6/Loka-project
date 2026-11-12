import test from 'node:test';
import assert from 'node:assert/strict';
import { api, queryString, ApiError } from '../src/lib/api.js';

test('meta expose villes, durées et frais sans réseau', async () => {
  const meta = await api('/meta');
  assert.ok(meta.cities['Cotonou'].includes('Fidjrossè'));
  assert.equal(meta.feeRate, 0.05);
  assert.equal(meta.currency, 'XOF');
  assert.ok(meta.durations.night);
});
test('comptes de démonstration connus', async () => {
  const accounts = await api('/demo-accounts');
  assert.equal(accounts.length, 3);
  assert.ok(accounts.every(a => a.email.endsWith('@loka.demo')));
});
test('route inconnue → 404', async () => {
  await assert.rejects(() => api('/ressource-inexistante'), e => e instanceof ApiError && e.status === 404);
});
test('queryString ignore les valeurs vides', () => {
  assert.equal(queryString({ city: 'Cotonou', q: '', page: 2, instant: false }), 'city=Cotonou&page=2');
});
