import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRows, formatText, parseText, rowFromPlayer, rowsToPlayers, teamForRole } from '../botc-web/js/playerRows.js';
import { player } from './helpers.js';

const row = (name, role, team = teamForRole(role)) => ({ name, role, team, manual: false });

test('team follows from the last role', () => {
    assert.deepEqual(['imp', 'Fortune teller', 'Snake Charmer + Witch', 'Gunslinger', 'Nonsense', ''].map(teamForRole),
        ['Evil', 'Good', 'Evil', '', '', '']);
});

test('reads name, roles and team change from text', () => {
    assert.equal(parseText('A> Imp').rows[0].name, 'A>');
    const { rows, errors } = parseText('Tom snake_charmer + witch good -> evil\nSarah Lin, fortune teller\n\nBo');
    assert.deepEqual(errors, []);
    assert.deepEqual(rows.map(r => [r.name, r.role, r.team]), [
        ['Tom', 'Snake Charmer + Witch', 'Good>Evil'], ['Sarah Lin', 'Fortune Teller', 'Good'], ['Bo', '', '']]);
});

for (const line of ['Sarah Lin Imp', 'Sarah Fortune Teller', 'Mike Chef Good->Evli']) {
    test(`rejects "${line}"`, () => assert.equal(parseText(line).errors.length, 1));
}

test('editing a game does not change its players, also through text', () => {
    const players = [
        player('A', 'Evil', 'Imp'), player('Sarah_Lin', 'Good', 'Pit-hag'), player('Tim', 'Evil', 'Gunslinger'),
        player('B', 'Evil', 'Witch', { roles: ['Snake_Charmer', 'Witch'], initial_team: 'Good' }),
        player('C', 'Evil', '', { initial_team: 'Good' }) // no role, changed team
    ];
    const rows = players.map(rowFromPlayer);
    assert.deepEqual(rowsToPlayers(rows), players);
    assert.deepEqual(rowsToPlayers(parseText(formatText(rows)).rows), players);
});

test('known players keep their spelling, new names get underscores', () => {
    const names = rowsToPlayers([row('sarah lin', 'Imp'), row('Kai Thompson', 'Chef'), row('New  Guy', 'Monk')], ['Sarah_Lin', 'Kai Thompson']).map(p => p.name);
    assert.deepEqual(names, ['Sarah_Lin', 'Kai Thompson', 'New_Guy']);
});

test('checks: teams and duplicates block, roles and setup do not', () => {
    const good = [row('A', 'Imp'), row('B', 'Spy'), row('C', 'Chef'), row('D', 'Monk'), row('E', 'Mayor')];
    assert.deepEqual(checkRows(good), { errors: [], roles: [], setup: [] });
    assert.equal(checkRows([]).errors.length, 1);
    assert.equal(checkRows([...good, row('a', 'Virgin')]).errors.length, 1);
    assert.equal(checkRows([...good, row('F', 'Gunslinger')]).errors.length, 1);
    assert.deepEqual(checkRows([...good, row('F', 'Nonsense', 'Good')]).roles, ['Unknown role: Nonsense']);
    assert.deepEqual(checkRows([...good.slice(1), row('F', 'Baron')]).setup, ['No Demon', '2 Minions, normally 1 with 5 players']);
    assert.deepEqual(checkRows([row('A', 'Legion'), row('B', 'Legion'), row('C', 'Chef')]).setup, []);
});
