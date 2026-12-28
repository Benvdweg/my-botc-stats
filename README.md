# BotC Stats

A free, open-source leaderboard and analytics dashboard for [Blood on the Clocktower](https://bloodontheclocktower.com/) communities. Track your group's games, ELO ratings, win rates, and more.

**[Live Demo](https://rossfw.github.io/botc-stats/botc-web/)**

**Features:**
- ELO-based leaderboard with player rankings; unexpected wins are worth more, based on earlier games on the same script
- Player profiles with their own link: rating history, best role, best teammate, recent games
- All games with search by player, role, script or title
- Statistics: scripts, characters, storytellers, game sizes, head-to-head matchups
- Works on GitHub Pages (free website/hosting) to share with friends
- Quick game logging: click the players, type the roles, the teams are filled in for you

## Quick Start (~20 minutes)

### 1. Create your own copy of this repo

1. Click the green **"Use this template"** button at the top of this page
2. Select **"Create a new repository"**
3. Give it a name (e.g., `my-botc-stats`), keep it **Public**, and click **Create repository**

Your site will immediately work in **demo mode** with sample data — no setup needed to preview it.

### 2. Create a free Supabase project

1. Go to [supabase.com](https://supabase.com) and sign up for a free account
2. Click **New Project**
3. Give it a name (e.g., `botc-stats`) and set a database password
4. Wait for the project to finish creating (takes about a minute)

### 3. Set up the database

1. In your Supabase project, click **SQL Editor** in the left sidebar
2. Click the **+** button to create a new query
3. Open the [`setup/schema.sql`](setup/schema.sql) file from this repo, copy its entire contents, and paste it into the SQL editor
4. Click the green **Run** button (or press Cmd+Enter)

This creates all the tables, security policies, and access codes.

**Important — change your access codes!** The schema creates two default codes that you **must** change before sharing your site:

1. In Supabase, click **Table Editor** in the left sidebar
2. Click the **access_codes** table
3. Right-click a row and select **Edit row** to change each code:
   - `change-me-submit` → your add code (share only with your group — this lets people log new games)
   - `change-me-edit` → your edit code (keep this to yourself — this lets you edit or fix existing games)

> **Keep both codes private to your group.** Anyone with the submit code can add games to your leaderboard.

### 4. Connect your site to Supabase

You need two values from Supabase. To find them:

**Project URL:**
1. Go to **Settings** (gear icon, left sidebar) > **General**
2. Find the **Project ID** and click **Copy** (it will look something like `lusnxllufwpptzwswctj`)
3. Your Project URL is: `https://` + your Project ID + `.supabase.co`
   - Example: if your Project ID is `lusnxllufwpptzwswctj`, your URL is `https://lusnxllufwpptzwswctj.supabase.co`

**Publishable Key:**
1. Go to **Settings** > **API Keys**
2. Find the **Publishable key** (create one if there is none yet) and copy it (it starts with `sb_publishable_`)

> **Important:** Never use a key that starts with `sb_secret_`: it gives full access to your database. The publishable key is meant to be public.

> **Using an older key?** Supabase is retiring the legacy `anon` key (starts with `eyJhb...`). Replace it with the publishable key; the setting is still called `supabaseAnonKey`.

Now edit your config file on GitHub:
1. In your new repo, navigate to **botc-web > js > site-config.js**
2. Click the **pencil icon** (edit button) in the top right of the file
3. Replace the placeholder values:

```javascript
const SITE_CONFIG = {
    supabaseUrl: 'https://your-project-id.supabase.co',    // https:// + your Project ID + .supabase.co
    supabaseAnonKey: 'sb_publishable_...',               // your Publishable key
    communityName: 'My BotC Group',                         // your group's name
    minGamesForLeaderboard: 1,
};
```

4. Click **Commit changes** at the bottom

### 5. Enable GitHub Pages

> **Note:** This may already be configured — check Settings > Pages first. If it already says "Deploy from a branch" with main / (root), skip to the URL below.

1. In your repo, go to **Settings** (tab at the top)
2. Click **Pages** in the left sidebar
3. Under "Source", select **Deploy from a branch**
4. Set branch to **main** and folder to **/ (root)**
5. Click **Save**

Your site will be live within a few minutes at:

```
https://yourusername.github.io/your-repo-name/botc-web/
```

> **Important:** The URL must end with `/botc-web/` — that's where the app lives. The base URL will just show this README.

## How to log games

1. Click **Add game** and enter the access code your group admin set up (only the first time)
2. Click the players, or use **Same players as last game**. New players go in the empty field at the bottom
3. Type a role and press Enter to continue with the next player. The team follows from the role; change it if needed, for example to "Good to Evil"
4. Choose the winner, script, storyteller and date, and save

An unsaved game is kept in your browser. To change or delete a game, open it and click **Edit game** (requires the edit code). Scripts can be added in the script list; with the edit code you can delete them there too.

**Type as text** lets you enter or paste all players at once, one per line:
- Basic: `Sarah_Lin Fortune_Teller` (underscores for spaces) or `Sarah Lin, Fortune Teller`
- Multiple roles: `Tom Snake_Charmer+Witch` (first role first)
- Team change: `Mike Chef Good->Evil`

## Configuration options

All settings are in `botc-web/js/site-config.js` (edit via the pencil icon on GitHub):

| Setting | Default | Description |
|---------|---------|-------------|
| `supabaseUrl` | `YOUR_SUPABASE_URL` | Your Supabase Project URL |
| `supabaseAnonKey` | `YOUR_SUPABASE_ANON_KEY` | Your Supabase **Publishable key** (starts with `sb_publishable_`) |
| `communityName` | `Blood on the Clocktower` | Shown in the site header |
| `minGamesForLeaderboard` | `1` | Min games to get a rank (others are shown as provisional) |
| `defaultRating` | `1500` | Starting ELO for new players |
| `kFactor` | `32` | ELO volatility (higher = bigger swings) |

## Project structure

```
botc-web/
  index.html          # Ranking
  games.html          # All games
  player.html         # Players (player.html?name=Sarah_Lin for a profile)
  analytics.html      # Statistics
  css/styles.css      # Styles (colors at the top)
  js/
    site-config.js    # YOUR SETTINGS (edit this!)
    supabase.js       # Database connection
    demo-data.js      # Sample data for demo mode
    app.js, gamesApp.js, playerApp.js, analyticsApp.js  # One for each page
    page.js, dialog.js, utils.js  # Shared by the pages
    gameForm.js       # Add and edit games
    gameDetail.js     # Details of one game
    gameSearch.js     # Search on the Games page
    playerRows.js     # Checks and converts the players in the form
    suggest.js        # Suggestions while typing
    config.js         # Character & script definitions
    elo.js            # ELO rating engine
    analytics.js, playerProfile.js, ratingChart.js  # Calculations and chart
setup/
  schema.sql          # Database setup (run first)
  migrations/         # Updates for existing databases
  seed-data.sql       # Sample data for Supabase (optional)
scripts/              # Daily backup (used by GitHub Actions)
tests/                # Automated tests (only needed for development)
```

## Restoring a game or backup

**Changed or deleted by accident?** The database keeps every old version. In the Supabase SQL Editor:

```sql
SELECT * FROM games_history ORDER BY history_id DESC;  -- find the version
SELECT restore_game(12);                               -- 12 = history_id
```

**Database lost?** GitHub saves all games every day to `games.json` in the `backups` branch of your repo (run it now via **Actions > Backup > Run workflow**). Older versions are in the history of that branch. The files contain the same data as your public website; access codes are not included.

## Tests

Only needed if you change the code. Requires [Node.js](https://nodejs.org) 22 or newer:

```
npm install
npm test
```

The database tests run in a temporary in-memory database; your Supabase data is never touched. GitHub also runs the tests on every push.

## Staying updated

Template repositories don't automatically sync when the original is updated. To get new features or bug fixes:

1. Check [RossFW/botc-stats](https://github.com/RossFW/botc-stats) for updates
2. Create a new repo from the template (click "Use this template" again)
3. Paste your `site-config.js` settings into the new copy
4. Update your GitHub Pages to point to the new repo

Your game data is safe in Supabase — it's not stored in the repo, so you won't lose anything.

### Security update for existing databases

If you created your database before `setup/migrations/001-secure-access.sql` existed, anyone could change your games and read your access codes. To fix this:

1. Paste [`setup/migrations/001-secure-access.sql`](setup/migrations/001-secure-access.sql) into the Supabase SQL Editor and click **Run**. Then do the same with [`002-limit-code-attempts.sql`](setup/migrations/002-limit-code-attempts.sql), which limits guessing of access codes, and with [`003-validation-and-history.sql`](setup/migrations/003-validation-and-history.sql), which refuses broken games and keeps old versions, and with [`004-game-date.sql`](setup/migrations/004-game-date.sql), which lets you choose the date of a game
2. Publish the updated website files
3. Change **both** codes in the `access_codes` table

## License

MIT - Use it, modify it, share it. Built for the BotC community.
