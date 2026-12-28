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

-- ---------- Game validation and history ----------

-- One broken game would stop the whole website from loading, so the database
-- only accepts complete games. This also protects edits in the Table Editor.
CREATE OR REPLACE FUNCTION public.is_valid_text_list(p_list JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
    v_item JSONB;
BEGIN
    IF p_list IS NULL OR jsonb_typeof(p_list) = 'null' THEN
        RETURN TRUE; -- optional
    END IF;
    IF jsonb_typeof(p_list) <> 'array' OR jsonb_array_length(p_list) > 50 THEN
        RETURN FALSE;
    END IF;
    FOR v_item IN SELECT value FROM jsonb_array_elements(p_list) LOOP
        IF jsonb_typeof(v_item) <> 'string' OR length(v_item #>> '{}') > 100 THEN
            RETURN FALSE;
        END IF;
    END LOOP;
    RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_valid_players(p_players JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
    p JSONB;
BEGIN
    IF p_players IS NULL OR jsonb_typeof(p_players) <> 'array'
        OR jsonb_array_length(p_players) NOT BETWEEN 1 AND 50 THEN
        RETURN FALSE;
    END IF;
    FOR p IN SELECT value FROM jsonb_array_elements(p_players) LOOP
        IF jsonb_typeof(p) <> 'object'
            OR jsonb_typeof(p->'name') IS DISTINCT FROM 'string'
            OR length(btrim(p->>'name')) NOT BETWEEN 1 AND 100
            OR (p->>'team') IS NULL OR (p->>'team') NOT IN ('Good', 'Evil')
            OR COALESCE(p->>'initial_team', 'Good') NOT IN ('Good', 'Evil')
            OR COALESCE(jsonb_typeof(p->'role'), 'null') NOT IN ('string', 'null')
            OR length(p->>'role') > 100
            OR NOT public.is_valid_text_list(p->'roles') THEN
            RETURN FALSE;
        END IF;
    END LOOP;
    RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION public.is_valid_modifiers(p_modifiers JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
BEGIN
    IF p_modifiers IS NULL OR jsonb_typeof(p_modifiers) = 'null' THEN
        RETURN TRUE; -- optional
    END IF;
    RETURN jsonb_typeof(p_modifiers) = 'object'
        AND public.is_valid_text_list(p_modifiers->'fabled')
        AND public.is_valid_text_list(p_modifiers->'lorics');
END;
$$;

ALTER TABLE public.games
    DROP CONSTRAINT IF EXISTS games_players_valid,
    DROP CONSTRAINT IF EXISTS games_modifiers_valid,
    DROP CONSTRAINT IF EXISTS games_text_length;
ALTER TABLE public.games
    ADD CONSTRAINT games_players_valid CHECK (public.is_valid_players(players)),
    ADD CONSTRAINT games_modifiers_valid CHECK (public.is_valid_modifiers(modifiers)),
    ADD CONSTRAINT games_text_length CHECK (
        length(game_mode) <= 200 AND length(story_teller) <= 200 AND length(episode_title) <= 200
    );
ALTER TABLE public.scripts DROP CONSTRAINT IF EXISTS scripts_name_valid;
ALTER TABLE public.scripts
    ADD CONSTRAINT scripts_name_valid CHECK (length(btrim(name)) BETWEEN 1 AND 200);

-- Every changed or deleted game is kept here. Not readable by visitors.
CREATE TABLE IF NOT EXISTS public.games_history (
    history_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    action TEXT NOT NULL,       -- 'UPDATE' or 'DELETE'
    game_id INTEGER NOT NULL,
    old_game JSONB NOT NULL     -- the game as it was before the change
);
ALTER TABLE public.games_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.games_history FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.save_game_history()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN
        RETURN NULL; -- nothing changed
    END IF;
    INSERT INTO public.games_history (action, game_id, old_game)
    VALUES (TG_OP, OLD.game_id, to_jsonb(OLD));
    RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS save_game_history ON public.games;
CREATE TRIGGER save_game_history
    AFTER UPDATE OR DELETE ON public.games
    FOR EACH ROW EXECUTE FUNCTION public.save_game_history();

-- Puts an old version back. Only for the owner, in the SQL Editor:
--   SELECT * FROM games_history ORDER BY history_id DESC;
--   SELECT restore_game(12);       -- 12 = history_id
--   SELECT restore_game(12, 60);   -- same, but as game number 60
CREATE OR REPLACE FUNCTION public.restore_game(p_history_id BIGINT, p_new_number INTEGER DEFAULT NULL)
RETURNS TEXT
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
    v_old public.games;
BEGIN
    SELECT (jsonb_populate_record(NULL::public.games, h.old_game)).* INTO v_old
    FROM public.games_history h WHERE h.history_id = p_history_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'History entry % not found', p_history_id;
    END IF;
    v_old.game_id := COALESCE(p_new_number, v_old.game_id);

    -- After a delete, the number may have been given to another game
    IF EXISTS (SELECT 1 FROM public.games g WHERE g.game_id = v_old.game_id AND g.id <> v_old.id) THEN
        RAISE EXCEPTION 'Game number % is in use by another game. Choose a free number: SELECT restore_game(%, <number>);',
            v_old.game_id, p_history_id;
    END IF;

    UPDATE public.games g SET
        game_id = v_old.game_id, date = v_old.date, players = v_old.players,
        winning_team = v_old.winning_team, game_mode = v_old.game_mode,
        story_teller = v_old.story_teller, modifiers = v_old.modifiers,
        episode_title = v_old.episode_title
    WHERE g.id = v_old.id;
    IF NOT FOUND THEN
        INSERT INTO public.games SELECT v_old.*;
    END IF;
    RETURN format('Game #%s restored', v_old.game_id);
END;
$$;

REVOKE ALL ON FUNCTION
    public.is_valid_text_list(JSONB),
    public.is_valid_players(JSONB),
    public.is_valid_modifiers(JSONB),
    public.save_game_history(),
    public.restore_game(BIGINT, INTEGER)
FROM PUBLIC, anon, authenticated;

-- ---------- Date of a game ----------

-- The date the website sends (YYYY-MM-DD), or the fallback if it sends none.
-- Stored as noon UTC, so it is the same day in every nearby time zone.
CREATE OR REPLACE FUNCTION public.game_date(p_game JSONB, p_fallback TIMESTAMPTZ)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE
    v_text TEXT := p_game->>'date';
    v_date DATE;
BEGIN
    IF v_text IS NULL THEN
        RETURN p_fallback;
    END IF;
    IF v_text !~ '^\d{4}-\d{2}-\d{2}$' THEN
        RAISE EXCEPTION 'Invalid date';
    END IF;
    v_date := v_text::DATE;
    IF v_date < DATE '2000-01-01' OR v_date > CURRENT_DATE + 1 THEN
        RAISE EXCEPTION 'The date cannot be in the future or before 2000.';
    END IF;
    RETURN (v_date + TIME '12:00') AT TIME ZONE 'UTC';
END;
$$;

REVOKE ALL ON FUNCTION public.game_date(JSONB, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_game(p_code TEXT, p_game JSONB)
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
        public.game_date(p_game, NOW()),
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

CREATE OR REPLACE FUNCTION public.update_game(p_code TEXT, p_game_id INTEGER, p_game JSONB)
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
        date = public.game_date(p_game, g.date),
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
