// Pure spelregels: geen DOM, geen netwerk. De state is gewone JSON (wordt bewaard in localStorage).
export const MAX_JOKERS = 5;

export function shuffle(list, rnd = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// deck: geschudde nummers; elk team krijgt er één als beginkaart.
export function createGame({ names, deck, target, jokers }) {
  if (deck.length < names.length + 1) throw new Error('Deze playlist heeft te weinig bruikbare nummers.');
  const rest = [...deck];
  const teams = names.map((name) => ({ name, jokers, cards: [rest.shift()] }));
  const g = { teams, deck: rest, target, turn: 0, phase: 'listen', current: null, slot: null, steal: null, winners: null };
  draw(g);
  return g;
}

function draw(g) {
  g.current = g.deck.shift() ?? null;
  g.slot = null;
  g.steal = null;
  g.guess = null;  // { title, artist } van het team aan de beurt
  g.named = false; // wist dat team titel en artiest?
  g.phase = 'listen';
  if (!g.current) finish(g);
}

function finish(g) {
  const most = Math.max(...g.teams.map((t) => t.cards.length));
  g.winners = g.teams.flatMap((t, i) => (t.cards.length === most ? [i] : []));
  g.slot = null;
  g.steal = null;
  g.phase = 'over';
}

// slot i = de plek vóór kaart i; gelijke jaren mogen aan beide kanten.
export function fits(cards, slot, year) {
  return (slot === 0 || cards[slot - 1].year <= year) && (slot === cards.length || year <= cards[slot].year);
}

export const canSteal = (g, i) => i !== g.turn && g.teams[i].jokers > 0;

// Wie krijgt de kaart? Teamindex, of null.
export function cardWinner(g) {
  const { cards } = g.teams[g.turn];
  // Zonder plek (tijd om) is het altijd mis, maar kapen kan nog.
  if (g.slot !== null && fits(cards, g.slot, g.current.year)) return g.turn;
  if (g.steal && fits(cards, g.steal.slot, g.current.year)) return g.steal.team;
  return null;
}

export function skip(g) {
  const team = g.teams[g.turn];
  if (g.phase !== 'listen' || team.jokers < 1) return;
  team.jokers--;
  draw(g);
}

// Gratis vervangen, voor nummers die niet willen afspelen.
export function replaceTrack(g) {
  if (g.phase === 'listen') draw(g);
}

// Pas hier verandert er iets aan de tijdlijnen, zodat het jaar tijdens de onthulling nog te corrigeren is.
export function endTurn(g) {
  if (g.phase !== 'reveal') return;
  const winner = cardWinner(g);
  if (g.steal) g.teams[g.steal.team].jokers--;
  if (g.named) g.teams[g.turn].jokers = Math.min(MAX_JOKERS, g.teams[g.turn].jokers + 1);
  if (winner !== null) {
    const { cards } = g.teams[winner];
    g.current.n = cards.length; // volgorde van winnen, voor het raam
    cards.push(g.current);
    cards.sort((a, b) => a.year - b.year);
    if (cards.length >= g.target) return finish(g);
  }
  g.turn = (g.turn + 1) % g.teams.length;
  draw(g);
}
