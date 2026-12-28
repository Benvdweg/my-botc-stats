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
-- (same as the files in migrations/)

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

-- Wrong code attempts, used to slow down guessing. Not readable by visitors.
CREATE TABLE IF NOT EXISTS public.code_attempts (
    client TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (client, code_hash)
);
ALTER TABLE public.code_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.code_attempts FROM PUBLIC, anon, authenticated;

-- Remove earlier versions (some return types changed)
DROP FUNCTION IF EXISTS public.validate_access_code(TEXT);
DROP FUNCTION IF EXISTS public.submit_game(TEXT, JSONB);
DROP FUNCTION IF EXISTS public.update_game(TEXT, INTEGER, JSONB);
DROP FUNCTION IF EXISTS public.delete_game(TEXT, INTEGER);
DROP FUNCTION IF EXISTS public.add_script(TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.delete_script(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.require_access_code(TEXT, BOOLEAN);

-- Internal: network address of the visitor (IPv6 is grouped per /64 network)
CREATE OR REPLACE FUNCTION public.request_client()
RETURNS TEXT
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE
    v_headers JSONB;
    v_ip INET;
BEGIN
    v_headers := NULLIF(current_setting('request.headers', TRUE), '')::jsonb;
    v_ip := TRIM(COALESCE(
        v_headers->>'cf-connecting-ip',
        split_part(v_headers->>'x-forwarded-for', ',', 1)
    ))::inet;
    IF v_ip IS NULL THEN
        RETURN 'unknown';
    END IF;
    IF family(v_ip) = 6 THEN
        RETURN network(set_masklen(v_ip, 64))::text;
    END IF;
    RETURN host(v_ip);
EXCEPTION WHEN OTHERS THEN
    RETURN 'unknown';
END;
$$;

-- Internal: returns the level of a code, or NULL if it is wrong.
-- Blocks after 10 different wrong codes per visitor in 15 minutes, or 300 in
-- total per hour. Repeating the same wrong code counts once, so an outdated
-- code saved in someone's browser does not lock them out.
CREATE OR REPLACE FUNCTION public.check_access_code(p_code TEXT)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_client TEXT := public.request_client();
    v_level TEXT;
BEGIN
    -- One check at a time, so parallel guesses cannot slip past the limit
    PERFORM pg_advisory_xact_lock(hashtext('botc_code_check'));

    IF (SELECT COUNT(*) FROM public.code_attempts a
        WHERE a.client = v_client AND a.attempted_at > NOW() - INTERVAL '15 minutes') >= 10
    OR (SELECT COUNT(*) FROM public.code_attempts a
        WHERE a.attempted_at > NOW() - INTERVAL '1 hour') >= 300 THEN
        RAISE EXCEPTION 'Too many wrong codes. Please try again later.';
    END IF;

    SELECT COALESCE(ac.permission_level, 'submit') INTO v_level
    FROM public.access_codes ac WHERE ac.code = p_code;
    IF FOUND THEN
        RETURN v_level;
    END IF;

    DELETE FROM public.code_attempts a WHERE a.attempted_at < NOW() - INTERVAL '1 hour';
    INSERT INTO public.code_attempts (client, code_hash)
    VALUES (v_client, md5(COALESCE(p_code, '')))
    ON CONFLICT (client, code_hash) DO UPDATE SET attempted_at = NOW();
    RETURN NULL;
END;
$$;

-- Internal: the response for a wrong code. This must be RETURNED and not
-- raised: an exception would also undo the registration of the attempt.
CREATE OR REPLACE FUNCTION public.invalid_code_response()
RETURNS JSONB
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
    PERFORM set_config('response.status', '400', TRUE);
    RETURN jsonb_build_object('message', 'Invalid confirmation code');
END;
$$;

-- Tells the website whether a code is valid, and its level
CREATE FUNCTION public.validate_access_code(input_code TEXT)
RETURNS TABLE(is_valid BOOLEAN, permission_level TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_level TEXT := public.check_access_code(input_code);
BEGIN
    IF v_level IS NOT NULL THEN
        RETURN QUERY SELECT TRUE, v_level;
    END IF;
END;
$$;

CREATE FUNCTION public.submit_game(p_code TEXT, p_game JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_row public.games;
BEGIN
    IF public.check_access_code(p_code) IS NULL THEN
        RETURN public.invalid_code_response();
    END IF;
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
    RETURN to_jsonb(v_row);
END;
$$;

CREATE FUNCTION public.update_game(p_code TEXT, p_game_id INTEGER, p_game JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_level TEXT := public.check_access_code(p_code);
    v_row public.games;
BEGIN
    IF v_level IS NULL THEN
        RETURN public.invalid_code_response();
    ELSIF v_level <> 'edit' THEN
        RAISE EXCEPTION 'Edit access required. Use the edit code.';
    END IF;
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
    RETURN to_jsonb(v_row);
END;
$$;

CREATE FUNCTION public.delete_game(p_code TEXT, p_game_id INTEGER)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_level TEXT := public.check_access_code(p_code);
BEGIN
    IF v_level IS NULL THEN
        RETURN public.invalid_code_response();
    ELSIF v_level <> 'edit' THEN
        RAISE EXCEPTION 'Edit access required. Use the edit code.';
    END IF;
    DELETE FROM public.games g WHERE g.game_id = p_game_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Game not found';
    END IF;
    RETURN jsonb_build_object('deleted', TRUE);
END;
$$;

CREATE FUNCTION public.add_script(p_code TEXT, p_name TEXT, p_category TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_row public.scripts;
BEGIN
    IF public.check_access_code(p_code) IS NULL THEN
        RETURN public.invalid_code_response();
    END IF;
    INSERT INTO public.scripts (name, category) VALUES (p_name, p_category)
    RETURNING * INTO v_row;
    RETURN to_jsonb(v_row);
END;
$$;

CREATE FUNCTION public.delete_script(p_code TEXT, p_name TEXT)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_level TEXT := public.check_access_code(p_code);
BEGIN
    IF v_level IS NULL THEN
        RETURN public.invalid_code_response();
    ELSIF v_level <> 'edit' THEN
        RAISE EXCEPTION 'Edit access required. Use the edit code.';
    END IF;
    DELETE FROM public.scripts s WHERE s.name = p_name;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Script not found';
    END IF;
    RETURN jsonb_build_object('deleted', TRUE);
END;
$$;

-- The helpers are internal; the rest may be called by the website
REVOKE ALL ON FUNCTION
    public.request_client(),
    public.check_access_code(TEXT),
    public.invalid_code_response()
FROM PUBLIC, anon, authenticated;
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
