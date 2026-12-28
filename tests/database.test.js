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
        "SELECT check_access_code('x')", 'SELECT request_client()'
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
test('migration 002 can be applied again', async () => {
    const migration = sql('migrations/002-limit-code-attempts.sql');
    await db.exec(migration);
    await db.exec(migration);
});
suite('after migration');
