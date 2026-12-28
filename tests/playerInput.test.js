import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTeamInput, findDuplicateNames, formatPlayersForTextarea } from '../botc-web/js/playerInput.js';
import { player } from './helpers.js';

const evil = text => parseTeamInput(text, 'Evil');

test('reads name, roles and team change', () => {
    const { players, errors, warnings } = evil('Tom snake_charmer + witch good -> evil');
    assert.deepEqual(players, [player('Tom', 'Evil', 'Witch', { roles: ['Snake_Charmer', 'Witch'], initial_team: 'Good' })]);
    assert.deepEqual([errors, warnings], [[], []]);
});

for (const line of ['Sarah Lin Imp', 'Sarah Fortune Teller', 'Mike Chef Evil->Good', 'Mike Chef Good->Evli']) {
    test(`rejects "${line}"`, () => assert.equal(evil(line).errors.length, 1));
}

test('unknown or missing role is a warning, not an error', () => {
    for (const line of ['Sarah Lin', 'Sarah']) {
        assert.equal(evil(line).errors.length, 0);
        assert.equal(evil(line).warnings.length, 1);
    }
});

test('editing a game does not change its players', () => {
    const players = [
        player('A', 'Evil', 'Imp'),
        player('B', 'Evil', 'Witch', { roles: ['Snake_Charmer', 'Witch'], initial_team: 'Good' }),
        player('C', 'Evil', '', { initial_team: 'Good' }) // no role, changed team
    ];
    assert.deepEqual(evil(formatPlayersForTextarea(players)).players, players);
});

test('finds duplicate names, ignoring case', () => {
    assert.deepEqual(findDuplicateNames([{ name: 'Sam' }, { name: 'Bo' }, { name: 'sam' }]), ['sam']);
});
