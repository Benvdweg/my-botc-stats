import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateCharacterElo } from '../botc-web/js/analytics.js';
import {
    recalcAll, getLeaderboard, getRatingDelta, ratingMargin, sortLeaderboard,
    GameBalance, Player, DEFAULT_RATING, ELO_K_FACTOR
} from '../botc-web/js/elo.js';
import { buildPlayerProfile } from '../botc-web/js/playerProfile.js';
import { game, player } from './helpers.js';

// Every game has new players, so only the balance influences the points
const fresh = (id, winner, script = 'Trouble Brewing') => game(id, {
    winning_team: winner, game_mode: script,
    players: [player(`G${id}`, 'Good'), player(`E${id}`, 'Evil', 'Imp')]
});
const evilStreak = Array.from({ length: 6 }, (_, i) => fresh(i + 1, 'Evil'));
const gain = (games, name) => recalcAll(games)[name].currentRating - DEFAULT_RATING;

test('a first Good win is worth more when Evil always won on that script', () => {
    const sameScript = gain([...evilStreak, fresh(7, 'Good')], 'G7');
    const otherScript = gain([...evilStreak, fresh(7, 'Good', 'Bad Moon Rising')], 'G7');
    assert.ok(sameScript > otherScript, 'the script itself counts most');
    assert.ok(otherScript > ELO_K_FACTOR / 2, 'a new script starts at the overall rate');
    assert.ok(gain([...evilStreak, fresh(7, 'Evil')], 'E7') < ELO_K_FACTOR / 2, 'the expected result is worth less');
});

test('a new game never changes the points of older games', () => {
    const before = recalcAll(evilStreak);
    const after = recalcAll([...evilStreak, fresh(7, 'Good')]);
    for (const name of Object.keys(before)) assert.equal(after[name].currentRating, before[name].currentRating);
});

test('balance starts at 50% and never reaches 0% or 100%', () => {
    const balance = new GameBalance();
    assert.equal(balance.evilChance('X'), 0.5);
    for (let i = 0; i < 500; i++) balance.record('X', 'Evil');
    assert.ok(balance.evilChance('X') > 0.9 && balance.evilChance('X') < 1);
    assert.equal(new GameBalance().evilChance(null), 0.5);
});

test('character ELO uses the balance too', () => {
    const ratings = calculateCharacterElo([...evilStreak, fresh(7, 'Good', 'Trouble Brewing')]
        .map((g, i) => i < 6 ? g : { ...g, players: [player('A', 'Good', 'Monk'), player('B', 'Evil', 'Vortox')] }));
    assert.ok(ratings.Monk.rating > DEFAULT_RATING + ELO_K_FACTOR / 2);
});

test('Travellers are not rated and do not influence others', () => {
    const base = game(1);
    const withTraveller = { ...base, players: [...base.players, player('Tim', 'Good', 'Gunslinger')] };
    const players = recalcAll([game(0, { players: [player('Tim', 'Good'), player('Zed', 'Evil', 'Imp')] }), withTraveller]);
    const reference = recalcAll([game(0, { players: [player('Tim', 'Good'), player('Zed', 'Evil', 'Imp')] }), base]);
    assert.equal(players.Ann.currentRating, reference.Ann.currentRating);
    assert.equal(players.Tim.currentRating, reference.Tim.currentRating);
    assert.deepEqual([players.Tim.gamesOverall, players.Tim.ratedGames], [2, 1]);
});

const ranked = (name, rating, games) => Object.assign(new Player(name), { currentRating: rating, gamesOverall: games, ratedGames: games });

test('equal ratings share a rank; provisional players have none', () => {
    const list = getLeaderboard([ranked('A', 1510, 9), ranked('B', 1499.6, 9), ranked('C', 1500.3, 9), ranked('D', 1490, 9), ranked('New', 1600, 1)], 5, true);
    assert.deepEqual(list.map(p => [p.name, p.rank]), [['A', 1], ['C', 2], ['B', 2], ['D', 4], ['New', null]]);
    assert.equal(getLeaderboard([ranked('New', 1600, 1)], 5).length, 0);
    assert.equal(getLeaderboard([ranked('New', 1600, 1)], 0)[0].rank, 1);
});

test('sorting: provisional last, then players without a value', () => {
    const entry = (name, evilWinPct, provisional = false) => ({ name, evilWinPct, provisional, rating: 1500, rank: provisional ? null : 1 });
    const list = [entry('none', null), entry('new', 100, true), entry('zero', 0), entry('high', 80)];
    const names = ascending => sortLeaderboard(list, 'evil', ascending).map(p => p.name);
    assert.deepEqual(names(false), ['high', 'zero', 'none', 'new']);
    assert.deepEqual(names(true), ['zero', 'high', 'none', 'new']);
});

test('no delta for players who did not play in the range', () => {
    const entry = getLeaderboard(recalcAll([game(1), fresh(2, 'Good')]), 1).find(p => p.name === 'Ann');
    assert.equal(getRatingDelta(entry, 2, 2), null);
    assert.ok(getRatingDelta(entry, 1, 2) > 0);
});

test('margin starts at half the K-factor and levels off', () => {
    assert.equal(ratingMargin(0), 0);
    assert.ok(Math.abs(ratingMargin(1) - ELO_K_FACTOR / 2) < 1e-9);
    assert.ok(ratingMargin(1000) < ELO_K_FACTOR * 10);
});

test('best role compares with the expected chance, not the plain win rate', () => {
    // Evil role: 4 of 5 won where Evil is the favourite. Good role: 3 of 4 won as underdog.
    const history = Array.from({ length: 40 }, (_, i) => fresh(i + 1, 'Evil'));
    const own = (id, team, role, winner) => game(id, { winning_team: winner, players: [player('Me', team, role), player(`X${id}`, team === 'Good' ? 'Evil' : 'Good', 'Mayor')] });
    const games = [...history,
        ...['Evil', 'Evil', 'Evil', 'Evil', 'Good'].map((w, i) => own(50 + i, 'Evil', 'Imp', w)),
        ...['Good', 'Good', 'Good', 'Evil'].map((w, i) => own(60 + i, 'Good', 'Chef', w))];
    assert.equal(buildPlayerProfile(games, 'Me').bestRole.name, 'Chef');
});
