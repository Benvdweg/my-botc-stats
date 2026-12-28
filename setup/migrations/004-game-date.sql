-- ==========================================
-- BotC Stats - Choose the date of a game (EXISTING databases)
-- ==========================================
-- Run 001, 002 and 003 first. Then paste this entire file into the Supabase SQL
-- Editor and click Run. Your games are kept. Safe to run more than once.
-- (New installations only need schema.sql, which already includes this.)

BEGIN;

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

COMMIT;
