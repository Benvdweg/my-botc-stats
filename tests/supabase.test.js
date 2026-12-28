import test from 'node:test';
import assert from 'node:assert/strict';
import { game } from './helpers.js';

// Fake Supabase library: no network, the real database is never used
let rows = [];
let requests = [];
function query() {
    const request = {};
    const builder = new Proxy({}, {
        get: (_, method) => {
            if (method === 'then') {
                const [from, to] = request.range?.[0] ?? [0, 999];
                requests.push(request);
                const response = { data: rows.slice(from, to + 1).slice(0, 1000), count: rows.length, error: null };
                return resolve => resolve(response);
            }
            return (...args) => {
                (request[method] ??= []).push(args);
                return builder;
            };
        }
    });
    return builder;
}
globalThis.window = { supabase: { createClient: () => ({ from: query }) } };
globalThis.document = {
    createElement: () => ({}),
    head: { appendChild: script => setTimeout(() => script.onload()) }
};

const { fetchGames, isDemoMode } = await import('../botc-web/js/supabase.js');
const options = { skip: isDemoMode() && 'Supabase is not configured' };

test('fetches all games, also above 1000', options, async () => {
    rows = Array.from({ length: 2345 }, (_, i) => game(i + 1));
    requests = [];
    const games = await fetchGames();
    assert.equal(games.length, 2345);
    assert.equal(games.at(-1).game_id, 2345);
    assert.equal(requests.length, 3);
});
