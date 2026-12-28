-- ==========================================
-- BotC Stats - Supabase Database Setup
-- ==========================================
-- Paste this entire file into your Supabase SQL Editor
-- (Dashboard > SQL Editor > New Query > Paste > Run)

-- 1. Games table - stores all game records
CREATE TABLE games (
    id SERIAL PRIMARY KEY,
    game_id INTEGER UNIQUE NOT NULL,
    date TIMESTAMPTZ DEFAULT NOW(),
    players JSONB NOT NULL,
    winning_team TEXT NOT NULL CHECK (winning_team IN ('Good', 'Evil')),
    game_mode TEXT,
    story_teller TEXT,
    modifiers JSONB DEFAULT NULL,
    episode_title TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Access codes table - controls who can add/edit games
CREATE TABLE access_codes (
    code TEXT PRIMARY KEY,
    description TEXT,
    permission_level TEXT DEFAULT 'submit' CHECK (permission_level IN ('submit', 'edit')),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Scripts table - tracks available game scripts
CREATE TABLE scripts (
    id SERIAL PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    category TEXT DEFAULT 'Normal' CHECK (category IN ('Normal', 'Teensyville')),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Insert default scripts
INSERT INTO scripts (name, category) VALUES
    ('Trouble Brewing', 'Normal'),
    ('Bad Moon Rising', 'Normal'),
    ('Sects & Violets', 'Normal')
ON CONFLICT (name) DO NOTHING;

-- 5. Insert your access codes (CHANGE THESE!)
-- 'submit' level: can add new games
-- 'edit' level: can add AND edit existing games
INSERT INTO access_codes (code, description, permission_level) VALUES
    ('change-me-submit', 'Add access code - share with your group', 'submit'),
    ('change-me-edit', 'Edit access code - keep this private', 'edit');

-- 6. Index for performance
CREATE INDEX idx_games_game_id ON games(game_id);

-- 7. Security: public read access, writing only with a valid access code
-- (same as migrations/001-secure-access.sql)

-- Remove every existing policy on these tables, whatever it is called
DO $$
DECLARE
    pol RECORD;
BEGIN
    FOR pol IN
        SELECT policyname, tablename FROM pg_policies
        WHERE schemaname = 'public' AND tablename IN ('games', 'access_codes', 'scripts')
    LOOP
        EXECUTE format('DROP POLICY %I ON public.%I', pol.policyname, pol.tablename);
    END LOOP;
END $$;

ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scripts ENABLE ROW LEVEL SECURITY;

-- Website visitors may only READ games and scripts. Access codes are not
-- readable at all. Writing is only possible via the functions below.
REVOKE ALL ON public.games, public.access_codes, public.scripts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.games, public.scripts TO anon, authenticated;

CREATE POLICY "Games are viewable by everyone" ON public.games
    FOR SELECT USING (true);
CREATE POLICY "Scripts are viewable by everyone" ON public.scripts
    FOR SELECT USING (true);

-- Tells the website whether a code is valid, and its level
DROP FUNCTION IF EXISTS public.validate_access_code(TEXT);
CREATE FUNCTION public.validate_access_code(input_code TEXT)
RETURNS TABLE(is_valid BOOLEAN, permission_level TEXT)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
    SELECT TRUE, ac.permission_level FROM public.access_codes ac WHERE ac.code = input_code;
$$;

-- Internal helper: stops with an error unless the code is good enough
CREATE OR REPLACE FUNCTION public.require_access_code(p_code TEXT, p_need_edit BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_level TEXT;
BEGIN
    SELECT ac.permission_level INTO v_level FROM public.access_codes ac WHERE ac.code = p_code;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Invalid confirmation code';
    END IF;
    IF p_need_edit AND v_level IS DISTINCT FROM 'edit' THEN
        RAISE EXCEPTION 'Edit access required. Use the edit code.';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_game(p_code TEXT, p_game JSONB)
RETURNS public.games
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_row public.games;
BEGIN
    PERFORM public.require_access_code(p_code, FALSE);
    -- One submission at a time, so two games never get the same number
    PERFORM pg_advisory_xact_lock(hashtext('botc_submit_game'));
    INSERT INTO public.games
        (game_id, date, players, winning_team, game_mode, story_teller, modifiers, episode_title)
    VALUES (
        (SELECT COALESCE(MAX(g.game_id), 0) + 1 FROM public.games g),
        NOW(),
        p_game->'players',
        p_game->>'winning_team',
        p_game->>'game_mode',
        p_game->>'story_teller',
        NULLIF(p_game->'modifiers', 'null'::jsonb),
        p_game->>'episode_title'
    )
    RETURNING * INTO v_row;
    RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_game(p_code TEXT, p_game_id INTEGER, p_game JSONB)
RETURNS public.games
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_row public.games;
BEGIN
    PERFORM public.require_access_code(p_code, TRUE);
    UPDATE public.games g SET
        players = p_game->'players',
        winning_team = p_game->>'winning_team',
        game_mode = p_game->>'game_mode',
        story_teller = p_game->>'story_teller',
        modifiers = NULLIF(p_game->'modifiers', 'null'::jsonb),
        episode_title = p_game->>'episode_title'
    WHERE g.game_id = p_game_id
    RETURNING g.* INTO v_row;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Game not found';
    END IF;
    RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_game(p_code TEXT, p_game_id INTEGER)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM public.require_access_code(p_code, TRUE);
    DELETE FROM public.games g WHERE g.game_id = p_game_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Game not found';
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.add_script(p_code TEXT, p_name TEXT, p_category TEXT)
RETURNS public.scripts
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_row public.scripts;
BEGIN
    PERFORM public.require_access_code(p_code, FALSE);
    INSERT INTO public.scripts (name, category) VALUES (p_name, p_category)
    RETURNING * INTO v_row;
    RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_script(p_code TEXT, p_name TEXT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM public.require_access_code(p_code, TRUE);
    DELETE FROM public.scripts s WHERE s.name = p_name;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Script not found';
    END IF;
END;
$$;

-- The helper is internal; the rest may be called by the website
REVOKE ALL ON FUNCTION public.require_access_code(TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
    public.validate_access_code(TEXT),
    public.submit_game(TEXT, JSONB),
    public.update_game(TEXT, INTEGER, JSONB),
    public.delete_game(TEXT, INTEGER),
    public.add_script(TEXT, TEXT, TEXT),
    public.delete_script(TEXT, TEXT)
TO anon, authenticated;

-- Let the Supabase API pick up the new functions immediately
NOTIFY pgrst, 'reload schema';
