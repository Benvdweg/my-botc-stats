import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

// Runs setup/schema.sql in a temporary in-memory Postgres
const sql = file => fs.readFileSync(new URL(`../setup/${file}`, import.meta.url), 'utf8');
const db = new PGlite();

// Same roles and default privileges as a Supabase project
await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated;
    GRANT USAGE ON SCHEMA public TO anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated;
`);
await db.exec(sql('schema.sql'));
await db.exec(sql('seed-data.sql'));

const SUBMIT = 'change-me-submit';
const EDIT = 'change-me-edit';
const NEW_GAME = { players: [{ name: 'A', role: 'Imp', team: 'Evil' }], winning_team: 'Evil', game_mode: 'X', story_teller: 'S', modifiers: null, episode_title: 'T' };

/** Run a query as an anonymous website visitor. */
async function visitor(query, params, ip = '1.1.1.1') {
    await db.query("SELECT set_config('request.headers', $1, false)", [JSON.stringify({ 'cf-connecting-ip': ip })]);
    await db.exec('SET ROLE anon');
    try {
        return (await db.query(query, params)).rows;
    } finally {
        await db.exec('RESET ROLE');
    }
}
const call = async (fn, args, ip) =>
    (await visitor(`SELECT ${fn}(${args.map((_, i) => `$${i + 1}`)}) AS result`, args, ip))[0].result;
const level = async (code, ip) =>
    (await visitor('SELECT * FROM validate_access_code($1)', [code], ip))[0]?.permission_level ?? null;
const resetAttempts = () => db.exec('DELETE FROM code_attempts');

function suite(label) {
    const denied = [
        'SELECT * FROM access_codes', 'SELECT * FROM code_attempts', 'DELETE FROM code_attempts',
        "INSERT INTO games (game_id, players, winning_team) VALUES (999, '[]', 'Good')",
        "UPDATE games SET story_teller = 'x'", 'DELETE FROM games', 'TRUNCATE games',
        "INSERT INTO scripts (name) VALUES ('x')", 'DELETE FROM scripts',
        "SELECT check_access_code('x')", 'SELECT request_client()',
        'SELECT * FROM games_history', 'DELETE FROM games_history', 'SELECT restore_game(1)',
        "SELECT game_date('{}', NOW())"
    ];
    for (const query of denied) {
        test(`${label}: visitor cannot: ${query}`, () => assert.rejects(visitor(query), /permission denied/));
    }

    test(`${label}: visitor can read games and scripts`, async () => {
        assert.ok((await visitor('SELECT * FROM games')).length > 0);
        assert.ok((await visitor('SELECT * FROM scripts')).length > 0);
    });

    test(`${label}: submit code adds, only edit code changes and deletes`, async () => {
        const added = await call('submit_game', [SUBMIT, NEW_GAME]);
        assert.equal(added.episode_title, 'T');
        assert.equal(added.modifiers, null);
        await assert.rejects(call('update_game', [SUBMIT, added.game_id, NEW_GAME]), /Edit access required/);
        await assert.rejects(call('delete_game', [SUBMIT, added.game_id]), /Edit access required/);
        const updated = await call('update_game', [EDIT, added.game_id, { ...NEW_GAME, story_teller: 'New' }]);
        assert.equal(updated.story_teller, 'New');
        await call('delete_game', [EDIT, added.game_id]);
        await assert.rejects(call('delete_game', [EDIT, added.game_id]), /Game not found/);
    });

    test(`${label}: wrong codes are refused and counted by every function`, async () => {
        await resetAttempts();
        const attempts = [
            ['submit_game', ['w1', NEW_GAME]], ['update_game', ['w2', 1, NEW_GAME]], ['delete_game', ['w3', 1]],
            ['add_script', ['w4', 'x', 'Normal']], ['delete_script', ['w5', 'Trouble Brewing']]
        ];
        for (const [fn, args] of attempts) {
            assert.equal((await call(fn, args)).message, 'Invalid confirmation code');
        }
        const { rows } = await db.query('SELECT COUNT(*)::int AS n FROM code_attempts');
        assert.equal(rows[0].n, 5);
    });

    test(`${label}: blocks a visitor after 10 different wrong codes`, async () => {
        await resetAttempts();
        for (let i = 0; i < 20; i++) await level('same');
        assert.equal(await level(EDIT), 'edit', 'repeating one wrong code counts once');
        for (let i = 0; i < 9; i++) await level(`guess${i}`);
        await assert.rejects(level(EDIT), /Too many wrong codes/);
        assert.equal(await level(EDIT, '2.2.2.2'), 'edit', 'other visitors are not blocked');
        await db.exec("UPDATE code_attempts SET attempted_at = NOW() - INTERVAL '16 minutes'");
        assert.equal(await level(EDIT), 'edit', 'unblocked after 15 minutes');
        await resetAttempts();
    });
}

suite('schema');
test('migrations can be applied again', async () => {
    for (const file of ['002-limit-code-attempts.sql', '003-validation-and-history.sql', '004-game-date.sql']) {
        await db.exec(sql(`migrations/${file}`));
        await db.exec(sql(`migrations/${file}`));
    }
});
suite('after migration');

test('schema.sql contains the same SQL as the migrations', () => {
    const normalize = text => text.replace(/\r\n/g, '\n');
    const schema = normalize(sql('schema.sql'));
    for (const file of ['002-limit-code-attempts.sql', '003-validation-and-history.sql', '004-game-date.sql']) {
        const body = normalize(sql(`migrations/${file}`)).split('\nBEGIN;\n')[1].split('\nCOMMIT;')[0].trim();
        assert.ok(schema.includes(body), `${file} differs from schema.sql`);
    }
});

const A = { name: 'A', role: 'Imp', roles: ['Imp'], team: 'Evil', initial_team: 'Evil' };
const broken = {
    'players missing': { players: undefined },
    'players null': { players: null },
    'players not a list': { players: {} },
    'no players': { players: [] },
    'player not an object': { players: ['A'] },
    'player without name': { players: [{ ...A, name: undefined }] },
    'blank name': { players: [{ ...A, name: ' ' }] },
    'name not text': { players: [{ ...A, name: 5 }] },
    'unknown team': { players: [{ ...A, team: 'X' }] },
    'no team': { players: [{ ...A, team: undefined }] },
    'unknown first team': { players: [{ ...A, initial_team: 'X' }] },
    'role not text': { players: [{ ...A, role: 5 }] },
    'roles not a list': { players: [{ ...A, roles: 'Imp' }] },
    'role in list not text': { players: [{ ...A, roles: [null] }] },
    'modifiers not an object': { modifiers: [] },
    'fabled not a list': { modifiers: { fabled: 5 } },
    'title too long': { episode_title: 'x'.repeat(201) },
    'unknown winner': { winning_team: 'X' }
};
for (const [name, change] of Object.entries(broken)) {
    test(`refuses a broken game: ${name}`, () =>
        assert.rejects(call('submit_game', [SUBMIT, { ...NEW_GAME, ...change }]), /violates/));
}

test('accepts optional fields being empty', async () => {
    const game = await call('submit_game', [SUBMIT, {
        ...NEW_GAME, players: [{ name: 'A', team: 'Good', role: '', roles: [''] }, { name: 'B', team: 'Evil' }],
        modifiers: { fabled: ['Djinn'] }, episode_title: null
    }]);
    await call('delete_game', [EDIT, game.game_id]);
});

test('changed and deleted games can be restored', async () => {
    const history = async () => (await db.query('SELECT * FROM games_history ORDER BY history_id DESC')).rows;
    const current = async id => (await db.query('SELECT * FROM games WHERE game_id = $1', [id])).rows[0];
    const added = await call('submit_game', [SUBMIT, NEW_GAME]);
    const original = await current(added.game_id);

    await call('update_game', [EDIT, added.game_id, { ...NEW_GAME, story_teller: 'Wrong' }]);
    const count = (await history()).length;
    await call('update_game', [EDIT, added.game_id, { ...NEW_GAME, story_teller: 'Wrong' }]);
    assert.equal((await history()).length, count, 'saving without changes adds nothing');
    await db.query('SELECT restore_game($1)', [(await history())[0].history_id]);
    assert.deepEqual(await current(added.game_id), original);

    await call('delete_game', [EDIT, added.game_id]);
    const deleted = (await history())[0];
    assert.equal(deleted.action, 'DELETE');
    await db.query('SELECT restore_game($1)', [deleted.history_id]);
    assert.deepEqual(await current(added.game_id), original);

    // Number reused by another game: refuse to overwrite it
    await call('delete_game', [EDIT, added.game_id]);
    const again = (await history())[0].history_id;
    const other = await call('submit_game', [SUBMIT, { ...NEW_GAME, story_teller: 'Other' }]);
    assert.equal(other.game_id, added.game_id);
    await assert.rejects(db.query('SELECT restore_game($1)', [again]), /in use by another game/);
    await db.query('SELECT restore_game($1, $2)', [again, 900]);
    assert.equal((await current(900)).story_teller, 'S');
    assert.equal((await current(other.game_id)).story_teller, 'Other');
});

test('the date can be chosen and changed', async () => {
    const day = game => new Date(game.date).toISOString().slice(0, 10);
    const today = new Date().toISOString().slice(0, 10);
    assert.equal(day(await call('submit_game', [SUBMIT, NEW_GAME])), today);

    const game = await call('submit_game', [SUBMIT, { ...NEW_GAME, date: '2026-05-04' }]);
    assert.equal(day(game), '2026-05-04');
    assert.equal(day(await call('update_game', [EDIT, game.game_id, NEW_GAME])), '2026-05-04', 'kept when not sent');
    assert.equal(day(await call('update_game', [EDIT, game.game_id, { ...NEW_GAME, date: '2026-05-05' }])), '2026-05-05');
    for (const date of ['2999-01-01', '1999-12-31', '2026-02-31', 'yesterday', '']) {
        await assert.rejects(call('submit_game', [SUBMIT, { ...NEW_GAME, date }]), /date/);
    }
});
