/** Short helpers to build test data. */
export const player = (name, team, role = 'Chef', extra = {}) =>
    ({ name, role, roles: [role], team, initial_team: team, ...extra });

export const game = (id, overrides = {}) => ({
    game_id: id,
    date: '2025-01-01',
    winning_team: 'Good',
    game_mode: 'Trouble Brewing',
    story_teller: 'Sam',
    modifiers: null,
    players: [player('Ann', 'Good'), player('Bob', 'Evil', 'Imp')],
    ...overrides
});
