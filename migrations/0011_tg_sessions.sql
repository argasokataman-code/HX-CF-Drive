-- Telegram QR login sessions. Each QR login gets its own row/token while all
-- sessions of one Telegram account resolve to the stable principal tg_<user_id>,
-- so files, stars and shares stay shared and logging out one device does not
-- revoke the others. Legacy tg_* rows in tokens are copied (not deleted) so old
-- sessions keep working during the transition.
CREATE TABLE tg_sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  name        TEXT NOT NULL,
  token_hash  TEXT NOT NULL UNIQUE,
  token_enc   TEXT,
  created_at  INTEGER NOT NULL
);

CREATE INDEX idx_tg_sessions_user ON tg_sessions(user_id);

INSERT OR IGNORE INTO tg_sessions (id, user_id, name, token_hash, token_enc, created_at)
SELECT id, substr(id, 4), name, token_hash, token_enc, created_at
FROM tokens
WHERE substr(id, 1, 3) = 'tg_';
