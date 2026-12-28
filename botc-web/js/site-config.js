/**
 * Site Configuration
 *
 * This is the ONLY file you need to edit to set up your community's site.
 * Everything else works out of the box.
 */

const SITE_CONFIG = {
    // ==========================================
    // REQUIRED: Supabase Connection
    // ==========================================
    // Get these from: Supabase Dashboard > Settings > API Keys
    // Never put a secret key (sb_secret_...) here!
    // Leave as-is to use demo mode with sample data.

    supabaseUrl: 'https://zovrdisqarvuegdbuucp.supabase.co',           // e.g., 'https://abcdefgh.supabase.co'
    supabaseAnonKey: 'sb_publishable_-LjaJg8si_Irt2K0GlxsEQ_F4rL1oFE',   // The "Publishable key" (safe to be public)

    // ==========================================
    // OPTIONAL: Customize Your Site
    // ==========================================

    // Community name shown in the header
    communityName: 'Blood on the Clocktower',

    // Minimum games a player needs to appear on the leaderboard
    minGamesForLeaderboard: 10,

    // ELO settings
    defaultRating: 1500,    // Starting ELO for new players
    kFactor: 16,            // How much each game affects ratings (higher = more volatile)
};

// Export for use in other modules
// (Do not modify below this line)
export default SITE_CONFIG;
