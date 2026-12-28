import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, mergeNameVariants, parseGameRange, compareCells, plural, winPctText } from '../botc-web/js/utils.js';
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

test('table cells sort by value, without a value last', () => {
    const cells = ['9.5%', '-', '100.0%', '0.0%'];
    assert.deepEqual([...cells].sort((a, b) => compareCells(a, b, true)), ['0.0%', '9.5%', '100.0%', '-']);
    assert.deepEqual([...cells].sort((a, b) => compareCells(a, b, false)), ['100.0%', '9.5%', '0.0%', '-']);
    assert.deepEqual(['b', 'A', 'c'].sort((a, b) => compareCells(a, b, true)), ['A', 'b', 'c']);
});

test('plural and win percentage texts', () => {
    assert.deepEqual([plural(0, 'game'), plural(1, 'game'), plural(2, 'loss', 'losses')], ['0 games', '1 game', '2 losses']);
    assert.deepEqual([winPctText(0, 0), winPctText(0, 2), winPctText(1, 2)], ['-', '0.0%', '50.0%']);
});
