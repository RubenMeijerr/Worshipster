import test from 'node:test';
import assert from 'node:assert/strict';
import * as r from './game.js';
globalThis.localStorage = { getItem: () => null, setItem() {} };
const { cleanTitle, earliestYear } = await import('./years.js');

const { guessIsRight } = await import('./guess.js');

const cards = (...years) => years.map((year) => ({ id: String(year), year }));
const start = (deck, extra) => r.createGame({ names: ['A', 'B'], deck: cards(...deck), target: 3, jokers: 1, ...extra });

test('plek klopt, ook bij gelijke jaren', () => {
  const line = cards(1980, 1990);
  assert.deepEqual([0, 1, 2].map((s) => r.fits(line, s, 1985)), [false, true, false]);
  assert.deepEqual([0, 1, 2].map((s) => r.fits(line, s, 1990)), [false, true, true]);
});

test('goede plek levert de kaart op en geeft de beurt door', () => {
  const g = start([1980, 1990, 2000, 2010]);
  Object.assign(g, { slot: 1, phase: 'reveal', named: [0, 1] });
  r.endTurn(g);
  assert.deepEqual(g.teams[0].cards.map((c) => c.year), [1980, 2000]);
  assert.deepEqual(g.teams.map((t) => t.jokers), [2, 2]);
  assert.equal(g.turn, 1);
  assert.equal(g.phase, 'listen');
});

test('kapen wint alleen als het team aan de beurt fout zit en kost altijd een joker', () => {
  for (const [slot, steal, winner] of [[0, 1, 1], [1, 0, 0]]) {
    const g = start([1980, 1990, 2000, 2010]);
    Object.assign(g, { slot, steal: { team: 1, slot: steal }, phase: 'reveal' });
    assert.equal(r.cardWinner(g), winner);
    r.endTurn(g);
    assert.equal(g.teams[1].jokers, 0);
  }
});

test('overslaan kost een joker en kan niet zonder', () => {
  const g = start([1980, 1990, 2000, 2010, 2015]);
  r.skip(g);
  assert.equal(g.current.year, 2010);
  r.skip(g);
  assert.equal(g.current.year, 2010);
});

test('winnen bij het doel, en op punten als het deck leeg is', () => {
  const g = start([1980, 1990, 2000, 2010], { target: 2 });
  Object.assign(g, { slot: 1, phase: 'reveal' });
  r.endTurn(g);
  assert.deepEqual([g.phase, g.winners], ['over', [0]]);
  const e = start([1980, 1990, 2000]);
  Object.assign(e, { slot: 0, phase: 'reveal' });
  r.endTurn(e);
  assert.deepEqual([e.phase, e.winners], ['over', [0, 1]]);
});

test('titels opschonen en vroegste jaar kiezen', () => {
  assert.equal(cleanTitle('Lied - Remastered 2011'), 'Lied');
  assert.equal(cleanTitle('Lied (feat. Iemand)'), 'Lied');
  assert.equal(cleanTitle('Nacht (In de stad)'), 'Nacht (In de stad)');
  const rec = (title, name, date) => ({ title, 'artist-credit': [{ name }], 'first-release-date': date });
  assert.equal(earliestYear([rec('Lied', 'Bänd', '1999-01-01'), rec('Lied', 'Band', '1975'), rec('Lied', 'Ander', '1950'), rec('Lied', 'Band', '')], 'Lied', 'Band'), 1975);
});

test('titel en artiest raden, met typefouten', () => {
  const track = { title: 'Zomeravond (Live) - Remastered 2011', artist: 'De Testband, Gast' };
  assert.ok(guessIsRight({ title: 'zomeravont', artist: 'testband' }, track));
  assert.ok(!guessIsRight({ title: 'Winterdag', artist: 'De Testband' }, track));
  assert.ok(!guessIsRight({ title: 'Zomeravond', artist: '' }, track));
});

test('tijd om zonder plek: mis, maar kapen kan nog', () => {
  const g = start([1980, 1990, 2000, 2010]);
  Object.assign(g, { slot: null, phase: 'reveal' });
  assert.equal(r.cardWinner(g), null);
  g.steal = { team: 1, slot: 1 };
  assert.equal(r.cardWinner(g), 1);
});
