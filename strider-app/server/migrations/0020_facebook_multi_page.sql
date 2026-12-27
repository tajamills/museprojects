-- 0020_facebook_multi_page.sql — Multiple Facebook Pages per account.
--
-- Until now a Facebook connection stored exactly ONE Page
-- (facebook_connections.page_id) and every post went to that Page;
-- "switching" Pages replaced it. facebook_pages stores one row per
-- connected Page, each with its own Page access token (AES-256-GCM
-- encrypted, same as the token on facebook_connections). The
-- facebook_connections row stays as the base connection (long-lived
-- user token + the primary Page, kept for backward compatibility and
-- as the publish fallback for pre-existing targets).
--
-- Backfill: every existing connection's current Page becomes its first
-- row in facebook_pages, so live connections (e.g. the owner's PM
-- Career Lab) keep posting with NO forced reconnect.
--
-- post_targets gains page_id/page_name: a Facebook target records the
-- exact Page it publishes to (name denormalized at creation so post
-- history stays accurate after renames/disconnects). NULL for other
-- platforms and for legacy targets. The uniqueness moves from
-- (post_id, account_id) to (post_id, account_id, page_id) so one post
-- can carry several Facebook targets on the same connected account.

CREATE TABLE IF NOT EXISTS facebook_pages (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  page_id TEXT NOT NULL,
  page_name TEXT NOT NULL,
  page_token_encrypted TEXT NOT NULL,
  connected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, page_id)
);
CREATE INDEX IF NOT EXISTS idx_facebook_pages_user ON facebook_pages(user_id);

INSERT INTO facebook_pages (user_id, page_id, page_name, page_token_encrypted, connected_at, updated_at)
SELECT user_id, page_id, page_name, page_token_encrypted, connected_at, updated_at
FROM facebook_connections
ON CONFLICT (user_id, page_id) DO NOTHING;

ALTER TABLE post_targets ADD COLUMN IF NOT EXISTS page_id TEXT;
ALTER TABLE post_targets ADD COLUMN IF NOT EXISTS page_name TEXT;
ALTER TABLE post_targets DROP CONSTRAINT IF EXISTS post_targets_post_id_account_id_key;
DROP INDEX IF EXISTS post_targets_post_account;
CREATE UNIQUE INDEX IF NOT EXISTS post_targets_post_account_page ON post_targets(post_id, account_id, page_id);
