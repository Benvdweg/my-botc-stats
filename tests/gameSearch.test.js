import test from 'node:test';
import assert from 'node:assert/strict';
import { filterGames } from '../botc-web/js/gameSearch.js';
import { game, player } from './helpers.js';

const games = [
    game(1, { episode_title: 'The (Great), 100% Game' }),
    game(12, { game_mode: 'Bad Moon Rising', story_teller: 'Sarah_Lin', players: [player('Zed', 'Evil', 'Po'), player('Ann', 'Good', 'Fool')] })
];
const find = query => filterGames(games, query).map(g => g.game_id);

test('search by title, script, storyteller, player and role', () => {
    assert.deepEqual(['great', '(great), 100%', 'moon', 'sarah lin', 'zed po', 'ann', 'ann fool', 'zed imp'].map(find),
        [[1], [1], [12], [12], [12], [1, 12], [12], []]);
    assert.deepEqual(find(' '), [1, 12]);
});

test('a number searches by game number only', () => {
    assert.deepEqual([find('1'), find('#12'), find('2')], [[1], [12], []]);
});
