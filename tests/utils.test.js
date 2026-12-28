import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, mergeNameVariants, parseGameRange } from '../botc-web/js/utils.js';
import { game, player } from './helpers.js';

test('escapeHtml makes HTML harmless', () => {
    assert.equal(escapeHtml(`<img src="x" onerror='a&b'>`), '&lt;img src=&quot;x&quot; onerror=&#39;a&amp;b&#39;&gt;');
    assert.equal(escapeHtml(null), '');
    assert.equal(escapeHtml(0), '0');
});

test('mergeNameVariants uses the most common spelling', () => {
    const games = [
        game(1, { players: [player('sarah', 'Good')], story_teller: 'SAM' }),
        game(2, { players: [player('Sarah', 'Good')], story_teller: 'Sam+Zed' }),
        game(3, { players: [player('Sarah', 'Good')] })
    ];
    const merged = mergeNameVariants(games);
    assert.deepEqual(merged.map(g => g.players[0].name), ['Sarah', 'Sarah', 'Sarah']);
    assert.deepEqual(merged.map(g => g.story_teller), ['Sam', 'Sam+Zed', 'Sam']);
    assert.equal(games[0].players[0].name, 'sarah', 'input is not modified');
});

const ranges = { '67-69': [67, 69], '69-67': [67, 69], '5': [5, 5], '5-': [5, null], 'abc': [null, null], '': [null, null], '1-2-3': [null, null] };
for (const [text, [start, end]] of Object.entries(ranges)) {
    test(`game range "${text}"`, () => assert.deepEqual(parseGameRange(text), { start, end }));
}
