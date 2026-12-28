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

/**
 * Parse game range input such as "67-69" or "67"
 * @param {string} text
 * @returns {{start: number|null, end: number|null}}
 */
export function parseGameRange(text) {
    const rangeStr = text.trim();
    if (!rangeStr) {
        return { start: null, end: null };
    }

    const parts = rangeStr.split('-');
    if (parts.length > 2) return { start: null, end: null };

    const [start, end] = [parts[0], parts[parts.length - 1]].map(part => {
        const number = parseInt(part, 10);
        return Number.isNaN(number) ? null : number;
    });

    // Accept a reversed range such as 69-67
    if (start !== null && end !== null && start > end) {
        return { start: end, end: start };
    }
    return { start, end };
}

/**
 * Link to the profile page of a player.
 */
export function profileUrl(name) {
    return `player.html?name=${encodeURIComponent(name)}`;
}

/** "1 game", "2 games". */
export function plural(count, word, many = `${word}s`) {
    return `${count} ${count === 1 ? word : many}`;
}

/** Win percentage as text, or "-" when there are no games. */
export function winPctText(wins, games) {
    return games > 0 ? `${(wins / games * 100).toFixed(1)}%` : '-';
}

/**
 * Compare two table cells for sorting: numbers and percentages by value, other
 * text alphabetically. Cells without a value ("-") always come last.
 */
export function compareCells(a, b, ascending) {
    if (a === '-' || b === '-') return (a === '-') - (b === '-');
    const x = parseFloat(a);
    const y = parseFloat(b);
    const isNumber = text => /^-?[\d.]+%?$/.test(text);
    const order = isNumber(a) && isNumber(b) ? x - y : a.localeCompare(b);
    return ascending ? order : -order;
}

/**
 * Let a table row, header or card be used with the mouse and the keyboard.
 */
export function onActivate(element, handler) {
    element.tabIndex = 0;
    element.onclick = handler;
    element.onkeydown = e => {
        if (e.target !== element || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault(); // Space would scroll the page
        handler(e);
        // Continue in the window that was opened, if any
        [...document.querySelectorAll('.modal-overlay.active')].at(-1)?.querySelector('.modal-close')?.focus();
    };
}
