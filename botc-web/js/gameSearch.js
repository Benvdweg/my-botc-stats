/**
 * Search in games by number, title, script, storyteller, player or role.
 */

const normalize = text => String(text || '').replace(/_/g, ' ').toLowerCase();

/** Every word must occur somewhere: "ben imp" finds games with Ben and an Imp. */
export function filterGames(games, query) {
    const text = normalize(query).trim();
    if (/^#?\d+$/.test(text)) {
        const number = Number(text.replace('#', ''));
        return games.filter(game => game.game_id === number);
    }
    const words = text.split(/\s+/).filter(word => word);
    return games.filter(game => {
        const content = normalize([
            game.episode_title, game.game_mode, game.story_teller,
            ...game.players.flatMap(player => [player.name, player.role, ...(player.roles || [])])
        ].join(' '));
        return words.every(word => content.includes(word));
    });
}
