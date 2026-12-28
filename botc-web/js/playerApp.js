/**
 * Players page. player.html shows all players, player.html?name=Sarah_Lin a profile.
 */

import { fetchGames } from './supabase.js';
import { getCharacterRoleType } from './config.js';
import { gameTitle, showGameDetail } from './gameDetail.js';
import { initGameForm } from './gameForm.js';
import { showPage } from './page.js';
import { buildPlayerProfile, findPlayerName, MIN_ROLE_GAMES, MIN_SHARED_GAMES } from './playerProfile.js';
import { renderRatingChart } from './ratingChart.js';
import { escapeHtml, onActivate, plural, profileUrl } from './utils.js';

const RECENT_GAMES = 10;

const byId = id => document.getElementById(id);
const display = text => escapeHtml(String(text || '').replace(/_/g, ' '));
const percent = value => value === null ? '-' : `${value.toFixed(0)}%`;
const roleClass = role => `role-${getCharacterRoleType(role).toLowerCase()}`;

showPage(async () => {
    const games = await fetchGames();
    initGameForm(games);

    const requested = new URLSearchParams(location.search).get('name') || '';
    const name = findPlayerName(games, requested);
    listPlayers(games, name);
    if (name) {
        showProfile(buildPlayerProfile(games, name));
    } else {
        byId('player-list').hidden = false;
        byId('not-found').textContent = requested ? `There is no player called "${requested}".` : '';
    }
});

function listPlayers(games, current) {
    const names = [...new Set(games.flatMap(game => game.players.map(player => player.name)))]
        .sort((a, b) => a.localeCompare(b));
    const select = byId('profile-select');
    select.hidden = !current;
    for (const name of names) select.add(new Option(name.replace(/_/g, ' '), name, false, name === current));
    select.addEventListener('change', () => {
        if (select.value) location.href = profileUrl(select.value);
    });
    byId('player-links').innerHTML = names
        .map(name => `<a href="${escapeHtml(profileUrl(name))}">${display(name)}</a>`).join('');
}

const stat = (label, value, detail, className = '', valueClass = '') => `
    <div class="stat ${className}">
        <div class="label">${label}</div>
        <div class="value ${valueClass}">${value}</div>
        <div class="detail">${detail}</div>
    </div>`;

function showProfile(profile) {
    const title = profile.name.replace(/_/g, ' ');
    document.title = `${title} - BotC Stats`;
    byId('profile-name').textContent = title;
    byId('profile').hidden = false;

    byId('profile-summary').innerHTML = [
        stat('Rating', `${profile.rating.toFixed(0)} <small>±${profile.margin.toFixed(0)}</small>`, profile.rank
            ? `Rank ${profile.rank} of ${profile.rankedPlayers}`
            : `${plural(profile.gamesUntilRank, 'more game')} until a rank`),
        stat('Won', percent(profile.winPct), `${profile.wins} of ${plural(profile.games, 'game')}`),
        stat('Won as Good', percent(profile.good.winPct), plural(profile.good.games, 'game'), 'good'),
        stat('Won as Evil', percent(profile.evil.winPct), plural(profile.evil.games, 'game'), 'evil')
    ].join('');

    showHighlights(profile);
    renderRatingChart(profile, byId('profile-chart'));
    byId('profile-roles').innerHTML = tallyRows(profile.roles, roleClass);
    byId('profile-scripts').innerHTML = tallyRows(profile.scripts);
    showGames(profile.history);
    setUpCopyButton(profile.name);
}

function showHighlights(profile) {
    const result = entry => `${percent(entry.winPct)} of ${plural(entry.games, 'game')}, expected ${percent(entry.expectedPct)}`;
    const player = (label, entry) => entry
        ? stat(label, `<a href="${escapeHtml(profileUrl(entry.name))}">${display(entry.name)}</a>`, result(entry), '', 'name')
        : stat(label, '-', `After ${MIN_SHARED_GAMES} games together`, '', 'name');
    const { bestRole, currentStreak: streak } = profile;

    byId('profile-highlights').innerHTML = [
        bestRole
            ? stat('Best role', display(bestRole.name), result(bestRole), '', `name ${roleClass(bestRole.name)}`)
            : stat('Best role', '-', `After ${MIN_ROLE_GAMES} games with one role`, '', 'name'),
        player('Best teammate', profile.bestTeammate),
        player('Toughest opponent', profile.toughestOpponent),
        stat('Current streak', streak > 0 ? plural(streak, 'win') : plural(-streak, 'loss', 'losses'),
            `Longest: ${plural(profile.longestWinStreak, 'win')}`, '', 'name')
    ].join('');
}

const tallyRows = (entries, className = () => '') => entries.map(entry => `<tr>
    <td class="${className(entry.name)}">${display(entry.name)}</td>
    <td class="num">${entry.games}</td>
    <td class="num">${percent(entry.winPct)}</td>
</tr>`).join('');

function showGames(history) {
    const render = items => byId('profile-games').replaceChildren(...items.map(({ game, win, team, roles, delta, expected, rated }) => {
        const row = document.createElement('tr');
        row.className = 'clickable';
        row.innerHTML = `
            <td>${escapeHtml(gameTitle(game))}</td>
            <td class="wide-only">${escapeHtml(game.game_mode || '-')}</td>
            <td class="${team === 'Good' ? 'good-text' : 'evil-text'}">${roles.filter(Boolean).map(display).join(' → ') || team}</td>
            <td class="wide-only num">${percent(expected * 100)}</td>
            <td>${win ? 'Won' : 'Lost'}</td>
            ${rated
                ? `<td class="num ${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '+' : ''}${delta.toFixed(1)}</td>`
                : '<td class="num" title="Travellers are not rated">-</td>'}`;
        onActivate(row, () => showGameDetail(game));
        return row;
    }));
    render(history.slice(0, RECENT_GAMES));

    if (history.length > RECENT_GAMES) {
        const button = byId('profile-show-all');
        button.textContent = `Show all ${history.length} games`;
        button.hidden = false;
        button.addEventListener('click', () => {
            render(history);
            button.hidden = true;
        });
    }
}

function setUpCopyButton(name) {
    const button = byId('profile-copy');
    const url = new URL(profileUrl(name), location.href).href;
    button.hidden = false;
    button.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(url);
            button.textContent = 'Copied';
            setTimeout(() => { button.textContent = 'Copy link'; }, 2000);
        } catch {
            window.prompt('Copy this link:', url); // No clipboard access
        }
    });
}
