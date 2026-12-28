/**
 * Reading and writing the player text fields ("Name Role [TeamHint]" per line).
 */

import { getCharacterRoleType } from './config.js';

// Optional third word on a player line: "Evil" or "Good->Evil"
const TEAM_HINT = /^(good|evil)(?:->(good|evil))?$/i;

/**
 * Parse team input text into player objects.
 * @param {string} text - One player per line: Name Role [TeamHint]
 * @param {string} team - Final team of these players ('Good' or 'Evil')
 * @returns {{players: Array, errors: string[], warnings: string[]}}
 *   errors block saving; warnings can be confirmed by the user
 */
export function parseTeamInput(text, team) {
    const players = [];
    const errors = [];
    const warnings = [];

    for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        // Allow spaces around + and ->
        const parts = trimmed.replace(/\s*(\+|->)\s*/g, '$1').split(/\s+/);
        const name = parts.shift();

        // The team hint is always last; the role may be missing
        const hint = parts.length > 0 ? parts[parts.length - 1].match(TEAM_HINT) : null;
        if (hint) parts.pop();

        if (parts.length > 1) {
            errors.push(`"${trimmed}": use "Name Role", with underscores instead of spaces (e.g. Sarah_Lin Fortune_Teller).`);
            continue;
        }
        if (parts.length === 1 && parts[0].includes('->')) {
            errors.push(`"${trimmed}": a team change must be Good->Evil or Evil->Good.`);
            continue;
        }
        if (hint && hint[2] && capitalize(hint[2]) !== team) {
            errors.push(`"${trimmed}": this player ends as ${capitalize(hint[2])}, but is listed in the ${team} team.`);
            continue;
        }

        // Process roles (split on +)
        const roles = (parts[0] || '').split('+').filter(r => r).map(r => standardizeRole(r));
        if (roles.length === 0) {
            warnings.push(`${name} has no role`);
        }
        for (const role of roles) {
            if (getCharacterRoleType(role) === 'Unknown') {
                warnings.push(`${name}: unknown role "${role}"`);
            }
        }

        players.push({
            name,
            role: roles[roles.length - 1] || '',
            roles: roles.length > 0 ? roles : [''],
            team,
            initial_team: hint ? capitalize(hint[1]) : team
        });
    }

    return { players, errors, warnings };
}

/**
 * Find player names that occur more than once in a game (ignoring case).
 */
export function findDuplicateNames(players) {
    const seen = new Set();
    const duplicates = new Set();
    for (const p of players) {
        const key = p.name.toLowerCase();
        if (seen.has(key)) duplicates.add(p.name);
        seen.add(key);
    }
    return [...duplicates];
}

/**
 * Format players array for textarea display
 */
export function formatPlayersForTextarea(players) {
    return players.map(p => {
        let line = p.name;

        // Add roles
        const roles = (p.roles || []).filter(r => r);
        if (roles.length > 0) {
            line += ' ' + roles.join('+');
        } else if (p.role) {
            line += ' ' + p.role;
        }

        // Add team hint if initial team differs from final team
        if (p.initial_team && p.initial_team !== p.team) {
            line += ' ' + p.initial_team + '->' + p.team;
        }

        return line;
    }).join('\n');
}

/**
 * Standardize a role name
 */
function standardizeRole(role) {
    if (!role) return '';
    const segments = role.split('_');
    return segments.map(seg => {
        if (!seg) return seg;
        return seg[0].toUpperCase() + seg.slice(1).toLowerCase();
    }).join('_');
}

/**
 * Capitalize first letter
 */
function capitalize(str) {
    if (!str) return str;
    return str[0].toUpperCase() + str.slice(1).toLowerCase();
}
