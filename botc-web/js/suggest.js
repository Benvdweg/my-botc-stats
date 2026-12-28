/**
 * Suggestions under a text field.
 */

let count = 0;

/**
 * @param {HTMLInputElement} input - Must be inside an element with class "suggest"
 * @param {Function} getOptions - Returns [{ text, note }]
 * @param {Object} settings
 *   separator  suggest per part ('+' or ',')
 *   fixed      fixed list, such as roles: Enter takes the first suggestion.
 *              For names it keeps the typed text, because a name can be new.
 *   onPick     called after a suggestion is filled in
 *   onEnter    called after Enter
 */
export function addSuggestions(input, getOptions, { separator = '+', fixed = false, onPick = () => {}, onEnter = () => {} } = {}) {
    const id = `suggest-${++count}`;
    let list = null;
    let found = [];
    let selected = -1;

    input.autocomplete = 'off';
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'false');

    function close() {
        list?.remove();
        list = null;
        found = [];
        selected = -1;
        input.setAttribute('aria-expanded', 'false');
        input.removeAttribute('aria-activedescendant');
    }

    function pick(index) {
        const before = input.value.slice(0, input.value.lastIndexOf(separator) + 1).trim();
        const joiner = separator === ',' ? ' ' : ` ${separator} `;
        const start = separator === ',' ? before : before.slice(0, -1).trim();
        input.value = (before ? start + joiner : '') + found[index].text;
        close();
        onPick();
    }

    function select(index) {
        selected = index;
        [...list.children].forEach((item, i) => item.setAttribute('aria-selected', i === index));
        if (index < 0) return;
        list.children[index].scrollIntoView({ block: 'nearest' });
        input.setAttribute('aria-activedescendant', list.children[index].id);
    }

    function open() {
        close();
        const query = input.value.slice(input.value.lastIndexOf(separator) + 1).trim().toLowerCase();
        if (!query) return;

        // "charmer" also finds "Snake Charmer"; names that start with the text come first
        const starts = text => text.toLowerCase().startsWith(query);
        found = getOptions()
            .filter(({ text }) => starts(text) || text.split(/[ -]/).some((_, i, words) => starts(words.slice(i).join(' '))))
            .sort((a, b) => starts(b.text) - starts(a.text))
            .slice(0, 8);
        if (found.length === 0 || (found.length === 1 && found[0].text.toLowerCase() === query)) {
            found = [];
            return;
        }

        list = document.createElement('ul');
        list.id = id;
        list.setAttribute('role', 'listbox');
        found.forEach(({ text, note }, i) => {
            const item = document.createElement('li');
            item.id = `${id}-${i}`;
            item.setAttribute('role', 'option');
            item.append(text);
            if (note) {
                const small = document.createElement('small');
                small.textContent = note;
                item.append(small);
            }
            item.addEventListener('mousedown', e => {
                e.preventDefault(); // Keep the focus in the field
                pick(i);
            });
            list.append(item);
        });
        input.parentNode.append(list);
        input.setAttribute('aria-controls', id);
        input.setAttribute('aria-expanded', 'true');
        select(fixed ? 0 : -1);
    }

    input.addEventListener('input', open);
    input.addEventListener('blur', close);
    input.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (list && selected >= 0) pick(selected);
            else close();
            onEnter();
        } else if (!list) {
            return;
        } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const next = selected + (e.key === 'ArrowDown' ? 1 : -1);
            select(Math.max(0, Math.min(found.length - 1, next)));
        } else if (e.key === 'Escape') {
            e.stopPropagation(); // Only close the list, not the dialog
            close();
        } else if (e.key === 'Tab') {
            pick(Math.max(selected, 0));
        }
    });
}
