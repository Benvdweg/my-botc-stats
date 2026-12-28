/**
 * The players in the game form. Each row has:
 *   name, role  as shown on screen ("Sarah Lin", "Snake Charmer + Witch")
 *   team        'Good', 'Evil', 'Good>Evil', 'Evil>Good' or '' (not chosen)
 *   manual      true if the team was chosen by hand instead of from the role
 */

import { getCharacterRoleType } from './config.js';

const TEAMS = ['Good', 'Evil', 'Good>Evil', 'Evil>Good'];

// These characters change the number of Demons or Minions
const SETUP_CHANGERS = ['atheist', 'kazali', 'legion', "lil'_monsta", 'lil_monsta', 'lord_of_typhon', 'riot', 'summoner'];

/** Text for on screen: "Sarah_Lin" -> "Sarah Lin". */
export const toText = value => (value || '').replace(/_/g, ' ');

const nameKey = name => toText(name).trim().replace(/\s+/g, ' ').toLowerCase();

const splitRoles = role => role.split('+').map(part => part.trim()).filter(part => part);

/** Role as stored: "fortune teller" -> "Fortune_Teller". */
function toRole(text) {
    return text.trim().split(/[\s_]+/)
        .map(word => word && word[0].toUpperCase() + word.slice(1).toLowerCase())
        .join('_');
}

/** Name as stored. Known players keep their existing spelling. */
export function toPlayerName(text, knownNames = []) {
    const key = nameKey(text);
    return knownNames.find(name => nameKey(name) === key) ?? text.trim().replace(/\s+/g, '_');
}

/** Team that belongs to a role; '' for Travellers and unknown roles. */
export function teamForRole(role) {
    const type = getCharacterRoleType(toRole(splitRoles(role).at(-1) || ''));
    if (type === 'Minions' || type === 'Demons') return 'Evil';
    return type === 'Townsfolk' || type === 'Outsiders' ? 'Good' : '';
}

export function rowFromPlayer(player) {
    const roles = (player.roles || []).filter(role => role);
    if (roles.length === 0 && player.role) roles.push(player.role);
    const role = roles.map(toText).join(' + ');
    const changed = player.initial_team && player.initial_team !== player.team;
    const team = changed ? `${player.initial_team}>${player.team}` : player.team;
    return { name: toText(player.name), role, team, manual: team !== teamForRole(role) };
}

/** Players as stored in the database. */
export function rowsToPlayers(rows, knownNames = []) {
    return rows.map(row => {
        const roles = splitRoles(row.role).map(toRole);
        const teams = row.team.split('>');
        return {
            name: toPlayerName(row.name, knownNames),
            role: roles.at(-1) || '',
            roles: roles.length > 0 ? roles : [''],
            team: teams.at(-1),
            initial_team: teams[0]
        };
    });
}

/**
 * Check the rows before saving.
 * @returns {{errors: string[], roles: string[], setup: string[]}} errors block
 *   saving; roles need a confirmation; setup is only shown as a hint
 */
export function checkRows(rows) {
    const errors = [];
    const roles = [];
    const setup = [];

    if (rows.length === 0) errors.push('Add the players.');
    const seen = new Set();
    for (const row of rows) {
        if (seen.has(nameKey(row.name))) errors.push(`${row.name} is listed more than once.`);
        seen.add(nameKey(row.name));
        if (!row.team) errors.push(`Choose a team for ${row.name}.`);

        const parts = splitRoles(row.role);
        if (parts.length === 0) roles.push(`${row.name} has no role`);
        for (const part of parts) {
            if (getCharacterRoleType(toRole(part)) === 'Unknown') roles.push(`Unknown role: ${part}`);
        }
    }

    // Compare with the standard setup once everyone has a role
    if (rows.length > 0 && rows.every(row => row.role.trim())) {
        const first = rows.map(row => toRole(splitRoles(row.role)[0] || ''));
        const count = type => first.filter(role => getCharacterRoleType(role) === type).length;
        const players = rows.length - count('Travellers');
        if (!first.some(role => SETUP_CHANGERS.includes(role.toLowerCase()))) {
            const demons = count('Demons');
            const minions = count('Minions');
            const normal = players >= 13 ? 3 : players >= 10 ? 2 : 1;
            if (demons !== 1) setup.push(demons === 0 ? 'No Demon' : `${demons} Demons`);
            if (minions !== normal) setup.push(`${minions} ${minions === 1 ? 'Minion' : 'Minions'}, normally ${normal} with ${players} players`);
        }
    }
    return { errors, roles, setup };
}

/**
 * Read players from text, one per line: "Sarah_Lin Fortune_Teller Good->Evil"
 * or, with spaces in the names, "Sarah Lin, Fortune Teller".
 * @returns {{rows: Array, errors: string[]}}
 */
export function parseText(text) {
    const rows = [];
    const errors = [];
    for (const original of text.split('\n')) {
        const line = original.trim().replace(/\s*\+\s*/g, '+')
            .replace(/\b(good|evil)\s*-?>\s*(good|evil)$/i, '$1>$2');
        if (!line) continue;

        const parts = line.includes(',') ? line.split(',').map(part => part.trim()).filter(part => part) : line.split(/\s+/);
        const name = toText(parts.shift());
        const last = (parts.at(-1) || '').toLowerCase();
        const team = TEAMS.find(option => option.toLowerCase() === last);
        if (team) parts.pop();

        if (!name || parts.length > 1) {
            errors.push(`"${original.trim()}": use an underscore for spaces (Sarah_Lin Fortune_Teller), or a comma between name and role.`);
        } else if ((parts[0] || '').includes('>')) {
            errors.push(`"${original.trim()}": a team change must be Good->Evil or Evil->Good.`);
        } else {
            const role = splitRoles(parts[0] || '').map(part => toText(toRole(part))).join(' + ');
            rows.push({ name, role, team: team || teamForRole(role), manual: Boolean(team) });
        }
    }
    return { rows, errors };
}

/** The reverse of parseText(). */
export function formatText(rows) {
    const compact = text => text.trim().replace(/\s*\+\s*/g, '+').replace(/\s+/g, '_');
    return rows.map(row => {
        const showTeam = row.team && row.team !== teamForRole(row.role);
        return [compact(row.name), compact(row.role), showTeam ? row.team.replace('>', '->') : ''].filter(part => part).join(' ');
    }).join('\n');
}
