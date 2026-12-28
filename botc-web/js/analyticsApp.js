/**
 * Statistics page.
 */

import { fetchGames, fetchScripts } from './supabase.js';
import { learnScriptSizes, setScriptCategories } from './config.js';
import { DEFAULT_RATING } from './elo.js';
import { closeDialog, openDialog, setUpDialog } from './dialog.js';
import { formatDate, gameTitle, showGameDetail } from './gameDetail.js';
import { initGameForm } from './gameForm.js';
import { showPage } from './page.js';
import { escapeHtml, onActivate, plural, profileUrl, winPctText } from './utils.js';
import {
    analyzeHeadToHead,
    calculateCharacterElo,
    extractStorytellers,
    getCharacterScriptBreakdown,
    StorytellerAnalytics
} from './analytics.js';

// Fewer games than this says little about a character: shown in grey, at the bottom
const MIN_CHARACTER_GAMES = 5;

// Expected Good win % from DP toy model (random executions, no abilities)
// Source: https://github.com/RossFW/BotC_Probability (5 and 6 players calculated with the same model)
const EXPECTED_GOOD_WIN_PCT = {
    5: 47, 6: 44, 7: 54, 8: 51, 9: 59, 10: 49, 11: 59, 12: 54, 13: 59, 14: 53, 15: 62
};

const byId = id => document.getElementById(id);
const display = text => escapeHtml(toText(text));
const toText = text => (text || '').replace(/_/g, ' ');
const percent = value => `${value.toFixed(1)}%`;

let allGames = [];
let analytics = null;       // Statistics of the games that match the filters
let characterRatings = {};  // Always based on all games
let storytellerChart = null;

const sorting = {};         // table id -> { key, ascending }

showPage(async () => {
    const [games, scripts] = await Promise.all([fetchGames(), fetchScripts()]);
    allGames = games;
    setScriptCategories(scripts);
    learnScriptSizes(allGames);
    initGameForm(allGames);
    characterRatings = calculateCharacterElo(allGames);

    const usesModifiers = allGames.some(game => game.modifiers?.fabled?.length || game.modifiers?.lorics?.length);
    document.querySelectorAll('.modifiers-only').forEach(element => { element.hidden = !usesModifiers; });

    fillSelect(byId('storyteller-filter'), extractStorytellers(allGames));
    setUpEvents();
    applyFilters();
});

function setUpEvents() {
    const tabs = [...document.querySelectorAll('.tab-btn')];
    tabs.forEach(tab => tab.addEventListener('click', () => {
        tabs.forEach(other => other.classList.toggle('active', other === tab));
        document.querySelectorAll('.tab-content').forEach(content => {
            content.classList.toggle('active', content.id === `${tab.dataset.tab}-tab`);
        });
    }));

    for (const id of ['storyteller-filter', 'game-type-filter', 'modifier-filter']) {
        byId(id).addEventListener('change', applyFilters);
    }
    byId('script-filter').addEventListener('change', showCharacters);
    byId('role-type-filter').addEventListener('change', showCharacters);
    byId('h2h-player1').addEventListener('change', showHeadToHead);
    byId('h2h-player2').addEventListener('change', showHeadToHead);
    byId('game-size-player-filter').addEventListener('change', showGameSizes);

    setUpDialog(byId('script-detail-modal'));
    setUpDialog(byId('character-detail-modal'));
    setUpDialog(byId('storyteller-detail-modal'));

    const showTable = {
        'scripts-table': showScripts,
        'characters-table': showCharacters,
        'storytellers-table': showStorytellers,
        'fabled-table': showModifiers,
        'lorics-table': showModifiers
    };
    document.querySelectorAll('.analytics-table th[data-sort]').forEach(header => onActivate(header, () => {
        const table = header.closest('table');
        const key = header.dataset.sort;
        const old = sorting[table.id];
        sorting[table.id] = { key, ascending: old?.key === key ? !old.ascending : false };
        table.querySelectorAll('th').forEach(other => other.classList.remove('sorted-asc', 'sorted-desc'));
        header.classList.add(sorting[table.id].ascending ? 'sorted-asc' : 'sorted-desc');
        showTable[table.id]();
    }));
}

function applyFilters() {
    analytics = new StorytellerAnalytics(
        allGames, byId('storyteller-filter').value, byId('modifier-filter').value, byId('game-type-filter').value);

    const { totalGames, goodPct, evilPct } = analytics.getSummary();
    byId('summary').textContent = totalGames > 0
        ? `${plural(totalGames, 'game')}, Good ${goodPct}%, Evil ${evilPct}%`
        : 'No games for these filters';

    const players = analytics.getPlayerNames();
    fillSelect(byId('script-filter'), Object.keys(analytics.scriptStats).sort((a, b) => a.localeCompare(b)), name => name || '(Unknown)', 3);
    fillSelect(byId('h2h-player1'), ['', ...players], name => toText(name) || 'First player', 0);
    fillSelect(byId('h2h-player2'), ['', ...players], name => toText(name) || 'Second player', 0);
    fillSelect(byId('game-size-player-filter'), players);

    showScripts();
    showCharacters();
    showHeadToHead();
    showGameSizes();
    showStorytellers();
    showModifiers();
}

/** Replace the options after the first `keep` ones; the selection stays if it still exists. */
function fillSelect(select, values, label = toText, keep = 1) {
    const selected = select.value;
    select.replaceChildren(...[...select.options].slice(0, keep), ...values.map(value => new Option(label(value), value)));
    if ([...select.options].some(option => option.value === selected)) select.value = selected;
    else select.selectedIndex = 0;
}

// ---------- Tables ----------

/** Sort by the clicked column, or by the number of games. */
function sorted(tableId, items) {
    const { key, ascending } = sorting[tableId] || { key: 'games', ascending: false };
    const direction = ascending ? 1 : -1;
    return [...items].sort((a, b) =>
        direction * (typeof a[key] === 'string' ? a[key].localeCompare(b[key]) : a[key] - b[key]));
}

/** Fill a table. Each row has cells (HTML), and optionally onClick and className. */
function fillTable(bodyId, rows) {
    const body = byId(bodyId);
    if (rows.length === 0) {
        const columns = body.closest('table').querySelectorAll('th').length;
        body.innerHTML = `<tr><td colspan="${columns}" class="muted">No games found</td></tr>`;
        return;
    }
    body.replaceChildren(...rows.map(({ cells, onClick, className = '' }) => {
        const row = document.createElement('tr');
        row.className = className;
        row.innerHTML = cells;
        if (onClick) onActivate(row, onClick);
        return row;
    }));
}

const winCells = (good, evil) => `<td class="good-text">${good}</td><td class="evil-text">${evil}</td>`;

function showScripts() {
    const scripts = analytics.getScriptStatsArray().map(([script, stats]) => ({ ...stats, script }));
    const rows = sorted('scripts-table', scripts).map(stats => ({
        cells: `
            <td class="strong">${escapeHtml(stats.script || '(Unknown)')}</td>
            <td><span class="category-badge">${escapeHtml(stats.category)}</span></td>
            <td>${stats.games}</td>
            ${winCells(percent(stats.good_pct), percent(stats.evil_pct))}`,
        onClick: () => showGameHistory(stats.script || '(Unknown)', stats.category,
            game => (game.game_mode || '') === stats.script)
    }));

    const totals = Object.entries(analytics.categoryTotals).filter(([, total]) => total.games > 0);
    for (const [category, total] of totals) {
        rows.push({
            className: 'total-row',
            cells: `
                <td>All ${escapeHtml(category)}</td>
                <td></td>
                <td>${total.games}</td>
                ${winCells(winPctText(total.good_wins, total.games), winPctText(total.evil_wins, total.games))}`,
            onClick: () => showGameHistory(`All ${category}`, '',
                game => analytics.scriptStats[game.game_mode || '']?.category === category)
        });
    }
    fillTable('scripts-body', rows);
}

function showCharacters() {
    const characters = analytics.getCharacterStats(byId('script-filter').value, byId('role-type-filter').value)
        .map(character => ({ ...character, elo: Math.round(characterRatings[character.character]?.rating ?? DEFAULT_RATING) }));
    const isRare = character => character.games < MIN_CHARACTER_GAMES;

    fillTable('characters-body', sorted('characters-table', characters)
        .sort((a, b) => isRare(a) - isRare(b))
        .map(character => ({
            className: isRare(character) ? 'few-games' : '',
            cells: `
                <td class="strong">${display(character.character)}</td>
                <td><span class="role-type-badge ${escapeHtml(character.role_type.toLowerCase())}">${escapeHtml(character.role_type)}</span></td>
                <td>${character.elo}</td>
                <td>${percent(character.win_pct)}</td>
                <td class="wide-only">${character.wins}</td>
                <td>${character.games}</td>`,
            onClick: () => showCharacterDetail(character)
        })));
}

function showGameSizes() {
    const player = byId('game-size-player-filter').value;
    const games = analytics.games.filter(game => player === 'All' || game.players.some(p => p.name === player));
    const sizes = [...new Set(games.map(game => game.players.length))].sort((a, b) => a - b);

    fillTable('game-size-body', sizes.map(size => {
        const ofSize = games.filter(game => game.players.length === size);
        const good = ofSize.filter(game => game.winning_team === 'Good').length;
        const minions = size >= 13 ? 3 : size >= 10 ? 2 : 1;
        const expected = EXPECTED_GOOD_WIN_PCT[size];
        return {
            cells: `
                <td class="strong">${size}</td>
                <td class="wide-only">1 Demon, ${plural(minions, 'Minion')}</td>
                <td>${ofSize.length}</td>
                <td class="good-text">${winPctText(good, ofSize.length)}</td>
                <td class="muted">${expected ? `${expected}%` : '-'}</td>
                <td class="evil-text">${winPctText(ofSize.length - good, ofSize.length)}</td>`,
            onClick: () => showGameHistory(`Games with ${size} players`, player === 'All' ? '' : toText(player),
                game => ofSize.includes(game))
        };
    }));
}

function showStorytellers() {
    fillTable('storytellers-body', sorted('storytellers-table', analytics.getStorytellerStats()).map(stats => ({
        cells: `
            <td class="strong">${display(stats.name)}</td>
            <td>${stats.games}</td>
            ${winCells(percent(stats.good_pct), percent(stats.evil_pct))}
            <td>${stats.balance.toFixed(1)}</td>`,
        onClick: () => showStorytellerDetail(stats)
    })));
}

function showModifiers() {
    const hasGames = analytics.getModifierSummary().totalMod > 0;
    byId('modifiers-no-data').hidden = hasGames;
    byId('modifiers-content').hidden = !hasGames;

    for (const type of ['fabled', 'lorics']) {
        const modifiers = Object.entries(analytics.modifierStats[type]).map(([name, stats]) => ({
            ...stats,
            name,
            good_pct: stats.good_wins / stats.games * 100,
            evil_pct: stats.evil_wins / stats.games * 100
        }));
        fillTable(`${type}-body`, sorted(`${type}-table`, modifiers).map(stats => ({
            cells: `
                <td class="strong">${display(stats.name)}</td>
                ${winCells(percent(stats.good_pct), percent(stats.evil_pct))}
                <td>${stats.good_wins}</td>
                <td>${stats.evil_wins}</td>
                <td>${stats.games}</td>`,
            onClick: () => showGameHistory(toText(stats.name), type === 'fabled' ? 'Fabled' : 'Loric',
                game => game.modifiers?.[type]?.includes(stats.name))
        })));
    }
}

// ---------- Head to head ----------

function showHeadToHead() {
    const first = byId('h2h-player1').value;
    const second = byId('h2h-player2').value;
    const ready = first && second && first !== second;
    byId('h2h-results').hidden = !ready;
    byId('h2h-message').textContent = ready ? '' : first && first === second ? 'Choose two different players.' : 'Choose two players.';
    if (!ready) return;

    const { same_team: same, opposite_teams: against } = analyzeHeadToHead(analytics.games, first, second);
    const one = against.players[first];
    const names = `${toText(first)} and ${toText(second)}`;
    const teamOf = (game, name) => game.players.find(player => player.name === name)?.team;

    // label is null for cards with a fixed label
    const card = (id, label, stats, detail, matches) => {
        const element = byId(id);
        if (label) element.querySelector('.label').textContent = label;
        element.querySelector('.value').textContent = stats.win_pct;
        element.querySelector('.detail').textContent = detail;
        onActivate(element, () => showGameHistory(names, element.querySelector('.label').textContent, game => {
            const teams = [teamOf(game, first), teamOf(game, second)];
            return teams[0] && teams[1] && matches(...teams);
        }));
    };
    const won = stats => stats.games > 0 ? `${stats.wins} of ${plural(stats.games, 'game')}` : 'No games';

    card('h2h-same', null, same, won(same), (a, b) => a === b);
    card('h2h-both-good', null, same.both_good, won(same.both_good), (a, b) => a === 'Good' && b === 'Good');
    card('h2h-both-evil', null, same.both_evil, won(same.both_evil), (a, b) => a === 'Evil' && b === 'Evil');

    // The other player won all remaining games
    const name = toText(first);
    card('h2h-against', `${name} won`, one, won({ wins: one.wins, games: against.games }), (a, b) => a !== b);
    card('h2h-first-good', `${name} won as Good`, one.when_good, won(one.when_good), (a, b) => a === 'Good' && b === 'Evil');
    card('h2h-first-evil', `${name} won as Evil`, one.when_evil, won(one.when_evil), (a, b) => a === 'Evil' && b === 'Good');
}

// ---------- Dialogs ----------

function showGameHistory(title, subtitle, matches) {
    const games = analytics.games.filter(matches).sort((a, b) => b.game_id - a.game_id);
    byId('script-detail-name').textContent = title;
    byId('script-detail-category').textContent = [subtitle, plural(games.length, 'game')].filter(text => text).join(', ');
    fillTable('script-detail-games-body', games.map(game => ({
        cells: `
            <td>${escapeHtml(gameTitle(game))}</td>
            <td>${escapeHtml(formatDate(game.date))}</td>
            <td class="${game.winning_team === 'Good' ? 'good-text' : 'evil-text'}">${escapeHtml(game.winning_team)}</td>
            <td class="wide-only">${display(game.story_teller || '-').replace(/\s*\+\s*/g, ', ')}</td>`,
        onClick: () => showGameDetail(game)
    })));
    openDialog(byId('script-detail-modal'));
}

function showCharacterDetail({ character, role_type: type, elo }) {
    const dialog = byId('character-detail-modal');
    const breakdown = getCharacterScriptBreakdown(analytics.games, character);
    const list = entries => entries.length === 0
        ? '<li class="muted">None</li>'
        : entries.map(([script, count]) => `<li><span>${escapeHtml(script)}</span><span>${count}</span></li>`).join('');

    byId('char-detail-name').textContent = toText(character);
    byId('char-detail-type').textContent = type;
    byId('char-detail-type').className = `role-type-badge ${type.toLowerCase()}`;
    byId('char-detail-elo').textContent = elo;
    byId('char-detail-winpct').textContent = `${breakdown.winPct}%`;
    byId('char-detail-games').textContent = breakdown.totalGames;
    byId('char-detail-wins-list').innerHTML = list(breakdown.winsByScript);
    byId('char-detail-losses-list').innerHTML = list(breakdown.lossesByScript);
    byId('char-detail-players').innerHTML = breakdown.players.map(([name, count]) =>
        `<span class="char-player-tag"><a href="${escapeHtml(profileUrl(name))}">${display(name)}</a><span class="play-count">${count}</span></span>`).join(' ');
    byId('char-detail-games-btn').onclick = () => {
        closeDialog(dialog);
        showGameHistory(toText(character), type, game => game.players.some(player =>
            player.role === character || player.roles?.includes(character)));
    };
    openDialog(dialog);
}

function showStorytellerDetail(stats) {
    const dialog = byId('storyteller-detail-modal');
    byId('st-detail-name').textContent = toText(stats.name);
    byId('st-detail-games').textContent = stats.games;
    byId('st-detail-good').textContent = percent(stats.good_pct);
    byId('st-detail-evil').textContent = percent(stats.evil_pct);
    byId('st-detail-games-btn').onclick = () => {
        closeDialog(dialog);
        showGameHistory(toText(stats.name), 'Storyteller', game =>
            (game.story_teller || '').split('+').some(name => name.trim() === stats.name));
    };
    openDialog(dialog);
    drawStorytellerChart(analytics.getStorytellerHistory(stats.name));
}

function drawStorytellerChart(history) {
    storytellerChart?.destroy();
    const axis = { ticks: { color: '#b0b2d3' }, grid: { color: '#3d437c' } };
    storytellerChart = new Chart(byId('st-winrate-chart'), {
        type: 'line',
        data: {
            labels: history.map(entry => `#${entry.game_id}`),
            datasets: [
                { label: 'Good won (%)', data: history.map(entry => entry.good_win_pct), borderColor: '#72b7f5', backgroundColor: '#72b7f5', tension: 0.2, pointRadius: 3 },
                { label: '50%', data: history.map(() => 50), borderColor: '#a08ce0', borderDash: [5, 5], borderWidth: 1, pointRadius: 0 }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: { y: { min: 0, max: 100, ...axis }, x: axis },
            plugins: { legend: { display: false } }
        }
    });
}
