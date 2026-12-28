import test from 'node:test';
import assert from 'node:assert/strict';
import { StorytellerAnalytics, analyzeHeadToHead, calculateCharacterElo } from '../botc-web/js/analytics.js';
import { recalcAll, getLeaderboard, getRatingDelta, DEFAULT_RATING, ELO_K_FACTOR } from '../botc-web/js/elo.js';
import { categorizeScript, getCharacterRoleType, learnScriptSizes } from '../botc-web/js/config.js';
import { game, player } from './helpers.js';

test('ELO: equal teams exchange half the K-factor', () => {
    const players = recalcAll([game(1)]);
    assert.equal(players.Ann.currentRating, DEFAULT_RATING + ELO_K_FACTOR / 2);
    assert.equal(players.Bob.currentRating, DEFAULT_RATING - ELO_K_FACTOR / 2);
});

test('character ELO uses the same settings as player ELO', () => {
    const ratings = calculateCharacterElo([game(1)]);
    assert.equal(ratings.Chef.rating, DEFAULT_RATING + ELO_K_FACTOR / 2);
    assert.equal(ratings.Imp.rating, DEFAULT_RATING - ELO_K_FACTOR / 2);
});

test('ELO: games are processed by number; delta covers the range', () => {
    const games = [game(2, { winning_team: 'Evil' }), game(1)];
    const ann = getLeaderboard(recalcAll(games), 1).find(p => p.name === 'Ann');
    assert.deepEqual(ann.gameHistory.map(g => g.gameNumber), [1, 2]);
    assert.equal(getRatingDelta(ann, 1, 1), ELO_K_FACTOR / 2);
});

test('storyteller filter matches whole names only', () => {
    const games = [game(1), game(2, { story_teller: 'Samantha' }), game(3, { story_teller: 'sam+Zed' })];
    assert.deepEqual(new StorytellerAnalytics(games, 'Sam').games.map(g => g.game_id), [1, 3]);
});

test('modifier statistics follow the filters', () => {
    const games = [game(1, { modifiers: { fabled: ['Djinn'], lorics: [] } })];
    assert.equal(new StorytellerAnalytics(games).getModifierSummary().fabledCount, 1);
    const filtered = new StorytellerAnalytics(games, 'All', 'none');
    assert.equal(filtered.getModifierSummary().totalMod, 0);
    assert.deepEqual(Object.keys(filtered.modifierStats.fabled), []);
});

test('head-to-head separates same and opposite teams', () => {
    const together = game(2, { players: [player('Ann', 'Good'), player('Bob', 'Good')] });
    const result = analyzeHeadToHead([game(1), together], 'Ann', 'Bob');
    assert.equal(result.total_together, 2);
    assert.equal(result.same_team.wins, 1);
    assert.equal(result.opposite_teams.players.Ann.wins, 1);
    assert.equal(result.opposite_teams.players.Bob.wins, 0);
});

for (const name of ['constructor', '__proto__']) {
    test(`"${name}" is a safe name everywhere`, () => {
        const games = [game(1, {
            game_mode: name, story_teller: name, modifiers: { fabled: [name], lorics: [] },
            players: [player(name, 'Good', name), player('Bob', 'Evil', 'Imp')]
        })];
        assert.equal(getLeaderboard(recalcAll(games), 1).length, 2);
        const stats = new StorytellerAnalytics(games);
        assert.equal(stats.getPlayerStats(name).games, 1);
        assert.equal(stats.getCharacterStats().length, 2);
        assert.equal(calculateCharacterElo(games)[name].games, 1);
        assert.equal(getCharacterRoleType(name), 'Unknown');
    });
}

test('head-to-head: a player may be called "games"', () => {
    const list = [game(1, { players: [player('games', 'Good'), player('Bob', 'Evil', 'Imp')] })];
    const result = analyzeHeadToHead(list, 'games', 'Bob').opposite_teams;
    assert.equal(result.games, 1);
    assert.equal(result.players.games.wins, 1);
    assert.equal(result.players.games.when_evil.win_pct, '-', 'no games is not 0%');
});

test('games of a deleted script keep their category', () => {
    const team = size => Array.from({ length: size }, (_, i) => player(`P${i}`, 'Good'));
    learnScriptSizes([
        game(1, { game_mode: 'Gone Big', players: team(9) }),
        game(2, { game_mode: 'Gone Small', players: team(5) })
    ]);
    assert.equal(categorizeScript('gone big'), 'Normal');
    assert.equal(categorizeScript('Gone Small'), 'Teensyville');
    learnScriptSizes([]);
});
