import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlayerProfile, findPlayerName } from '../botc-web/js/playerProfile.js';
import { DEFAULT_RATING, ELO_K_FACTOR } from '../botc-web/js/elo.js';
import { profileUrl } from '../botc-web/js/utils.js';
import { game, player } from './helpers.js';

// Ann (Good) with Cas against Bob; won: W W L W W
const games = ['Good', 'Good', 'Evil', 'Good', 'Good'].map((winner, i) => game(i + 1, {
    winning_team: winner,
    players: [player('Ann', 'Good', i < 3 ? 'Chef' : 'Monk'), player('Cas', 'Good', 'Mayor'), player('Bob', 'Evil', 'Imp')]
}));

test('finds players regardless of case and spaces', () => {
    const list = [game(1, { players: [player('Sarah_Lin', 'Good')] })];
    for (const name of ['Sarah_Lin', 'sarah lin', ' SARAH_LIN ']) assert.equal(findPlayerName(list, name), 'Sarah_Lin');
    assert.equal(findPlayerName(list, 'Sarah'), null);
    assert.equal(findPlayerName(list, ''), null);
});

test('profile link survives special characters', () => {
    const name = 'A&B=c #1?';
    assert.equal(new URL(profileUrl(name), 'https://x.test/').searchParams.get('name'), name);
});

test('totals, streaks and highlights', () => {
    const ann = buildPlayerProfile(games, 'Ann', 1);
    assert.deepEqual([ann.games, ann.wins, ann.winPct], [5, 4, 80]);
    assert.deepEqual([ann.good.games, ann.evil.games, ann.evil.winPct], [5, 0, null]);
    assert.deepEqual([ann.currentStreak, ann.longestWinStreak], [2, 2]);
    assert.equal(ann.bestRole.name, 'Chef', 'Monk has too few games');
    assert.equal(ann.bestTeammate.name, 'Cas');
    assert.equal(ann.toughestOpponent.name, 'Bob');
    assert.equal(buildPlayerProfile(games.slice(0, 3), 'Ann', 1).currentStreak, -1);
    assert.equal(buildPlayerProfile(games.slice(0, 3), 'Ann', 1).bestTeammate, null);
});

test('history is newest first and adds up to the rating', () => {
    const ann = buildPlayerProfile(games, 'Ann', 1);
    assert.deepEqual(ann.history.map(entry => entry.game.game_id), [5, 4, 3, 2, 1]);
    assert.equal(ann.history.at(-1).delta, ELO_K_FACTOR / 2);
    const sum = ann.history.reduce((total, entry) => total + entry.delta, DEFAULT_RATING);
    assert.ok(Math.abs(sum - ann.rating) < 1e-9);
});

test('rank only with enough games', () => {
    assert.equal(buildPlayerProfile(games, 'Bob', 5).rank, 3);
    const early = buildPlayerProfile(games, 'Bob', 8);
    assert.deepEqual([early.rank, early.gamesUntilRank], [null, 3]);
});
