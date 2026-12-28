/**
 * The dialog with all details of one game. Shared by all pages.
 */

import { getCharacterRoleType } from './config.js';
import { openDialog, setUpDialog } from './dialog.js';
import { openEditGame } from './gameForm.js';
import { escapeHtml, profileUrl } from './utils.js';

const text = value => escapeHtml((value || '').replace(/_/g, ' '));
const nameList = value => (value || '-').split('+').map(name => text(name.trim())).join(', ');

let dialog = null;

export const formatDate = date => date ? new Date(date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '-';

export const gameTitle = game => game.episode_title || `Game #${game.game_id}`;

export function showGameDetail(game) {
    if (!dialog) {
        dialog = document.createElement('div');
        dialog.className = 'modal-overlay';
        dialog.id = 'game-detail-modal';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        dialog.innerHTML = '<div class="modal"><button class="modal-close" aria-label="Close">&times;</button><div id="game-detail"></div></div>';
        document.body.append(dialog);
        setUpDialog(dialog);
    }

    const team = name => {
        const players = game.players.filter(player => player.team === name);
        return `<div>
            <h3 class="${name.toLowerCase()}-text">${name}</h3>
            <ul class="team-list">${players.map(player => {
                const roles = (player.roles || []).filter(role => role);
                if (roles.length === 0 && player.role) roles.push(player.role);
                const changed = player.initial_team && player.initial_team !== player.team;
                return `<li>
                    <a href="${escapeHtml(profileUrl(player.name))}">${text(player.name)}</a>
                    <span class="role-${getCharacterRoleType(player.role || '').toLowerCase()}">${roles.map(text).join(' → ') || '-'}</span>
                    ${changed ? `<small class="muted">was ${text(player.initial_team)}</small>` : ''}
                </li>`;
            }).join('')}</ul>
        </div>`;
    };
    const modifiers = [...(game.modifiers?.fabled || []), ...(game.modifiers?.lorics || [])];
    const winner = game.winning_team === 'Good' ? 'good' : 'evil';

    dialog.querySelector('#game-detail').innerHTML = `
        <h2 id="game-detail-title">${escapeHtml(gameTitle(game))}</h2>
        <p class="muted">${game.episode_title ? `#${game.game_id}, ` : ''}${escapeHtml(formatDate(game.date))}</p>
        <dl class="facts">
            <div><dt>Winner</dt><dd class="${winner}-text">${text(game.winning_team)}</dd></div>
            <div><dt>Script</dt><dd>${escapeHtml(game.game_mode || '-')}</dd></div>
            <div><dt>Storyteller</dt><dd>${nameList(game.story_teller)}</dd></div>
            ${modifiers.length > 0 ? `<div><dt>Fabled and Lorics</dt><dd>${modifiers.map(text).join(', ')}</dd></div>` : ''}
        </dl>
        <div class="teams">${team('Good')}${team('Evil')}</div>
        <button id="game-detail-edit">Edit game</button>`;
    dialog.setAttribute('aria-labelledby', 'game-detail-title');
    dialog.querySelector('#game-detail-edit').addEventListener('click', () => openEditGame(game.game_id));
    openDialog(dialog);
}
