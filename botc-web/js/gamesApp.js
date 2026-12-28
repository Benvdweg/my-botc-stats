/**
 * Games page: all games, newest first, with search and filters.
 */

import { fetchGames, fetchScripts } from './supabase.js';
import { categorizeScript, learnScriptSizes, setScriptCategories } from './config.js';
import { filterGames } from './gameSearch.js';
import { formatDate, showGameDetail } from './gameDetail.js';
import { initGameForm } from './gameForm.js';
import { showPage } from './page.js';
import { escapeHtml, onActivate, plural } from './utils.js';

const PAGE_SIZE = 50;
const byId = id => document.getElementById(id);
const display = text => escapeHtml((text || '-').replace(/_/g, ' ').replace(/\s*\+\s*/g, ', '));

let games = [];
let visible = PAGE_SIZE;

showPage(async () => {
    const [allGames, scripts] = await Promise.all([fetchGames(), fetchScripts()]);
    games = [...allGames].sort((a, b) => b.game_id - a.game_id);
    setScriptCategories(scripts);
    learnScriptSizes(games);
    initGameForm(games);

    for (const id of ['search', 'type', 'winner']) {
        byId(id).addEventListener('input', () => { visible = PAGE_SIZE; render(); });
    }
    byId('more').addEventListener('click', () => { visible += PAGE_SIZE; render(); });
    render();
});

function render() {
    const found = filterGames(games, byId('search').value).filter(game =>
        (byId('type').value === 'all' || categorizeScript(game.game_mode) === byId('type').value)
        && (byId('winner').value === 'all' || game.winning_team === byId('winner').value));

    byId('count').textContent = plural(found.length, 'game');
    byId('more').hidden = found.length <= visible;
    byId('games').replaceChildren(...found.slice(0, visible).map(game => {
        const row = document.createElement('tr');
        row.className = 'clickable';
        row.innerHTML = `
            <td class="muted">${game.game_id}</td>
            <td class="strong">${escapeHtml(game.episode_title || '-')}</td>
            <td>${escapeHtml(game.game_mode || '-')}</td>
            <td class="wide-only">${display(game.story_teller)}</td>
            <td class="wide-only num">${game.players.length}</td>
            <td><span class="winner-tag ${game.winning_team === 'Good' ? 'good' : 'evil'}">${escapeHtml(game.winning_team)}</span></td>
            <td class="wide-only num">${escapeHtml(formatDate(game.date))}</td>`;
        onActivate(row, () => showGameDetail(game));
        return row;
    }));
}
