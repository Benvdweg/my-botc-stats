/**
 * Shared helpers for Blood on the Clocktower stats.
 */

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/**
 * Escape a value for safe use in an HTML string (text or quoted attribute).
 * Use this for ALL database values that end up in innerHTML.
 * @param {*} value
 * @returns {string}
 */
export function escapeHtml(value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"']/g, ch => HTML_ESCAPES[ch]);
}

/**
 * Block page scrolling while any modal is open. Call after opening or closing one.
 */
export function updateScrollLock() {
    document.body.style.overflow = document.querySelector('.modal-overlay.active') ? 'hidden' : '';
}

/**
 * Merge names that only differ in upper/lower case ("sarah" and "Sarah"), so
 * they count as one person. The most used spelling wins. Input is not modified.
 * @param {Array} games
 * @returns {Array} Games with consistent player and storyteller names
 */
export function mergeNameVariants(games) {
    const splitStorytellers = value => (value || '').split('+').map(n => n.trim()).filter(n => n);

    const counts = new Map(); // spelling -> times used
    for (const game of games) {
        const names = [...(game.players || []).map(p => p.name), ...splitStorytellers(game.story_teller)];
        for (const name of names) counts.set(name, (counts.get(name) || 0) + 1);
    }

    const preferred = new Map(); // lowercase name -> spelling
    for (const [name, count] of counts) {
        const key = String(name).toLowerCase();
        if (!preferred.has(key) || count > counts.get(preferred.get(key))) preferred.set(key, name);
    }
    if (preferred.size === counts.size) return games; // No variants

    const fix = name => preferred.get(String(name).toLowerCase());
    return games.map(game => ({
        ...game,
        players: (game.players || []).map(p => ({ ...p, name: fix(p.name) })),
        story_teller: game.story_teller && splitStorytellers(game.story_teller).map(fix).join('+')
    }));
}
