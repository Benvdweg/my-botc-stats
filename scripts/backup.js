/**
 * Save all games and scripts as JSON files: node scripts/backup.js <folder>
 * Uses only the public read access from site-config.js.
 * Stops with an error (and writes nothing) if the data looks incomplete.
 */
import fs from 'node:fs';
import path from 'node:path';
import SITE_CONFIG from '../botc-web/js/site-config.js';

const folder = process.argv[2];
if (!folder) throw new Error('Usage: node scripts/backup.js <folder>');

const { supabaseUrl, supabaseAnonKey } = SITE_CONFIG;
if (!supabaseUrl || supabaseUrl === 'YOUR_SUPABASE_URL') {
    console.log('Demo mode: nothing to back up.');
    process.exit(0);
}

async function fetchAll(table, order) {
    const rows = [];
    while (true) {
        const url = `${supabaseUrl}/rest/v1/${table}?select=*&order=${order}&limit=1000&offset=${rows.length}`;
        const response = await fetch(url, { headers: { apikey: supabaseAnonKey } });
        if (!response.ok) throw new Error(`${table}: HTTP ${response.status} ${await response.text()}`);
        const page = await response.json();
        if (page.length === 0) return rows;
        rows.push(...page);
    }
}

const [games, scripts] = await Promise.all([fetchAll('games', 'game_id'), fetchAll('scripts', 'id')]);
if (games.length === 0) throw new Error('No games received; keeping the previous backup.');

fs.mkdirSync(folder, { recursive: true });
fs.writeFileSync(path.join(folder, 'games.json'), JSON.stringify(games, null, 2) + '\n');
fs.writeFileSync(path.join(folder, 'scripts.json'), JSON.stringify(scripts, null, 2) + '\n');
console.log(`Saved ${games.length} games and ${scripts.length} scripts.`);
