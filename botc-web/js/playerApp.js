/**
 * Player profile page: player.html?name=Sarah_Lin
 */

import { fetchGames } from './supabase.js';
import { getCharacterRoleType } from './config.js';
import { pctToStr } from './elo.js';
import { buildPlayerProfile, findPlayerName, MIN_ROLE_GAMES, MIN_SHARED_GAMES } from './playerProfile.js';
import { renderRatingChart } from './ratingChart.js';
import { escapeHtml, profileUrl } from './utils.js';
import SITE_CONFIG from './site-config.js';

const RECENT_GAMES = 10;

const byId = id => document.getElementById(id);
const display = text => escapeHtml(String(text || '').replace(/_/g, ' '));
const plural = (count, word, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;
const percent = value => value === null ? '-' : `${pctToStr(value)}%`;
const record = entry => `${percent(entry.winPct)} won in ${plural(entry.games, 'game')} (expected ${percent(entry.expectedPct)})`;

async function init() {
    try {
        const games = await fetchGames();
        const requested = new URLSearchParams(location.search).get('name') || '';
        const name = findPlayerName(games, requested);

        fillPlayerSelect(games, name);
        byId('loading').style.display = 'none';
        byId('content').style.display = 'block';

        if (name) {
            showProfile(buildPlayerProfile(games, name));
        } else {
            byId('profile-name').textContent = requested ? 'Player not found' : 'Choose a player';
            byId('profile-empty').textContent = requested
                ? `There is no player called "${requested}". Choose someone from the list.`
                : 'Choose someone from the list to see their profile.';
            byId('profile-empty').style.display = 'block';
        }
    } catch (error) {
        console.error('Failed to load profile:', error);
        byId('loading').style.display = 'none';
        byId('error').style.display = 'block';
    }
}

function fillPlayerSelect(games, current) {
    const select = byId('profile-select');
    const names = [...new Set(games.flatMap(game => game.players.map(player => player.name)))]
        .sort((a, b) => a.localeCompare(b));
    for (const name of names) {
        select.add(new Option(name.replace(/_/g, ' '), name, false, name === current));
    }
    select.addEventListener('change', () => {
        if (select.value) location.href = profileUrl(select.value);
    });
}

function showProfile(profile) {
    const title = profile.name.replace(/_/g, ' ');
    document.title = `${title} - ${SITE_CONFIG.communityName || 'BotC Stats'}`;
    byId('profile-name').textContent = title;
    byId('profile-body').style.display = 'block';

    const card = (value, label, detail, type = '') => `
        <div class="player-stat-card ${type}">
            <div class="stat-value">${value}</div>
            <div class="stat-label">${label}</div>
            <div class="stat-detail">${detail}</div>
        </div>`;
    byId('profile-summary').innerHTML = [
        card(`${profile.rating.toFixed(0)} <small class="rating-margin">±${profile.margin.toFixed(0)}</small>`, 'Rating', profile.rank
            ? `Rank ${profile.rank} of ${profile.rankedPlayers}`
            : `${plural(profile.gamesUntilRank, 'more game')} needed for a rank`),
        card(percent(profile.winPct), 'Overall Win %', `${profile.wins} of ${plural(profile.games, 'game')}`),
        card(percent(profile.good.winPct), 'Good Win %', plural(profile.good.games, 'game'), 'good'),
        card(percent(profile.evil.winPct), 'Evil Win %', plural(profile.evil.games, 'game'), 'evil')
    ].join('');

    showHighlights(profile);
    renderRatingChart(profile, byId('profile-chart'));
    showRoles(profile.roles);
    showGames(profile.history);
    setUpCopyButton(profile.name);
}

function showHighlights(profile) {
    const highlight = (label, value, detail) => `
        <div class="profile-highlight">
            <div class="label">${label}</div>
            <div class="value">${value}</div>
            <div class="detail">${detail}</div>
        </div>`;
    const player = (label, entry) => entry
        ? highlight(label, `<a class="profile-link" href="${escapeHtml(profileUrl(entry.name))}">${display(entry.name)}</a>`, record(entry))
        : highlight(label, '-', `Needs ${MIN_SHARED_GAMES} games with the same person`);

    const streak = profile.currentStreak;
    byId('profile-highlights').innerHTML = [
        profile.bestRole
            ? highlight('Best role', display(profile.bestRole.name), record(profile.bestRole))
            : highlight('Best role', '-', `Needs ${MIN_ROLE_GAMES} games with the same role`),
        player('Best teammate', profile.bestTeammate),
        player('Toughest opponent', profile.toughestOpponent),
        highlight('Current streak', streak > 0 ? plural(streak, 'win') : plural(-streak, 'loss', 'losses'),
            `Longest: ${plural(profile.longestWinStreak, 'win')} in a row`)
    ].join('');
}

function showRoles(roles) {
    byId('profile-roles').innerHTML = roles.map(role => {
        const type = getCharacterRoleType(role.name);
        return `<tr>
            <td>${display(role.name)}</td>
            <td><span class="role-type-badge ${type.toLowerCase()}">${type}</span></td>
            <td>${role.games}</td>
            <td>${percent(role.winPct)}</td>
        </tr>`;
    }).join('');
}

function showGames(history) {
    const render = items => {
        byId('profile-games').innerHTML = items.map(({ game, win, team, roles, delta, expected, rated }) => `<tr>
            <td>${escapeHtml(game.episode_title || `#${game.game_id}`)}</td>
            <td>${display(game.game_mode) || '-'}</td>
            <td class="${team === 'Good' ? 'good-text' : 'evil-text'}">${roles.filter(Boolean).map(display).join(' → ') || team}</td>
            <td>${(expected * 100).toFixed(0)}%</td>
            <td>${win ? 'Won' : 'Lost'}</td>
            ${rated
                ? `<td class="${delta >= 0 ? 'delta-positive-text' : 'delta-negative-text'}">${delta >= 0 ? '+' : ''}${delta.toFixed(1)}</td>`
                : '<td title="Travellers are not rated">-</td>'}
        </tr>`).join('');
    };
    render(history.slice(0, RECENT_GAMES));

    if (history.length > RECENT_GAMES) {
        const button = byId('profile-show-all');
        button.textContent = `Show all ${history.length} games`;
        button.style.display = 'inline-block';
        button.addEventListener('click', () => {
            render(history);
            button.style.display = 'none';
        });
    }
}

function setUpCopyButton(name) {
    const button = byId('profile-copy');
    const url = new URL(profileUrl(name), location.href).href;
    button.style.display = 'inline-block';
    button.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(url);
            button.textContent = 'Link copied!';
            setTimeout(() => { button.textContent = 'Copy link'; }, 2000);
        } catch {
            window.prompt('Copy this link:', url); // No clipboard access
        }
    });
}

init();
