/**
 * Ranking page.
 */

import { fetchGames, fetchScripts } from './supabase.js';
import { categorizeScript, learnScriptSizes, setScriptCategories } from './config.js';
import { getLeaderboard, getRatingDelta, MIN_GAMES_FOR_LEADERBOARD, recalcAll, sortLeaderboard } from './elo.js';
import { initGameForm } from './gameForm.js';
import { showPage } from './page.js';
import { escapeHtml, onActivate, parseGameRange, plural, profileUrl } from './utils.js';

const byId = id => document.getElementById(id);

let games = [];
let leaderboard = [];
let sort = { column: 'rating', ascending: false };

showPage(async () => {
    const [allGames, scripts] = await Promise.all([fetchGames(), fetchScripts()]);
    games = allGames;
    setScriptCategories(scripts);
    learnScriptSizes(games);
    initGameForm(games);

    byId('type').addEventListener('change', calculate);
    byId('range').addEventListener('input', render);
    document.querySelectorAll('th[data-sort]').forEach(header => onActivate(header, () => {
        const column = header.dataset.sort;
        const ascending = sort.column === column ? !sort.ascending : column === 'name' || column === 'rank';
        sort = { column, ascending };
        render();
    }));
    calculate();
});

function calculate() {
    const type = byId('type').value;
    const selected = type === 'all' ? games : games.filter(game => categorizeScript(game.game_mode) === type);
    leaderboard = getLeaderboard(recalcAll(selected), undefined, true);

    byId('rating-note').hidden = type === 'all';
    byId('rating-note').textContent = `Separate ratings, calculated from ${type} games only.`;
    renderWinBar(selected);
    render();
}

function renderWinBar(selected) {
    const good = selected.filter(game => game.winning_team === 'Good').length;
    const evil = selected.length - good;
    byId('win-bar').hidden = selected.length === 0;
    byId('win-bar').innerHTML = [['good', 'Good', good], ['evil', 'Evil', evil]]
        .filter(([, , wins]) => wins > 0)
        .map(([className, team, wins]) => {
            const percent = wins / selected.length * 100;
            return `<span class="${className}" style="width: ${percent}%">${team} won ${wins} (${percent.toFixed(0)}%)</span>`;
        }).join('');
}

function percentCell(value, className = '') {
    if (value === null) return `<td class="pct ${className}">-</td>`;
    return `<td class="pct ${className}">${value.toFixed(0)}% <i><b style="width: ${value}%"></b></i></td>`;
}

function render() {
    const { start, end } = parseGameRange(byId('range').value);
    const showChange = start !== null && end !== null;
    byId('change-header').hidden = !showChange;

    document.querySelectorAll('th[data-sort]').forEach(header => {
        const active = header.dataset.sort === sort.column;
        header.classList.toggle('sorted-asc', active && sort.ascending);
        header.classList.toggle('sorted-desc', active && !sort.ascending);
    });

    const rows = [];
    for (const player of sortLeaderboard(leaderboard, sort.column, sort.ascending)) {
        if (player.provisional && !rows.some(row => row.className === 'group')) {
            const group = document.createElement('tr');
            group.className = 'group';
            group.innerHTML = `<td colspan="8">Fewer than ${plural(MIN_GAMES_FOR_LEADERBOARD, 'game')}, no rank yet</td>`;
            rows.push(group);
        }

        const change = showChange ? getRatingDelta(player, start, end) : null;
        const changeText = change === null ? '-' : `${change >= 0 ? '+' : ''}${change.toFixed(1)}`;
        const row = document.createElement('tr');
        row.className = player.provisional ? 'clickable provisional' : 'clickable';
        row.innerHTML = `
            <td class="${player.rank && player.rank <= 3 ? `rank-${player.rank}` : 'muted'}">${player.rank ?? ''}</td>
            <td class="strong">${escapeHtml(player.name.replace(/_/g, ' '))}</td>
            <td class="rating">${player.rating.toFixed(0)} <small>±${player.margin.toFixed(0)}</small></td>
            ${showChange ? `<td class="${change > 0 ? 'up' : change < 0 ? 'down' : ''}">${changeText}</td>` : ''}
            ${percentCell(player.overallWinPct)}
            ${percentCell(player.goodWinPct, 'good wide-only')}
            ${percentCell(player.evilWinPct, 'evil wide-only')}
            <td class="num">${player.gamesPlayed}</td>`;
        onActivate(row, () => { location.href = profileUrl(player.name); });
        rows.push(row);
    }
    byId('ranking').replaceChildren(...rows);
}
