-- ==========================================
-- BotC Stats - Game validation and history (EXISTING databases)
-- ==========================================
-- Run 001 and 002 first. Then paste this entire file into the Supabase SQL
-- Editor and click Run. Your games are kept. Safe to run more than once.
-- (New installations only need schema.sql, which already includes this.)

BEGIN;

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

COMMIT;
