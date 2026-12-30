-- Telegram QR login requests. Only hashes are stored; the browser keeps the poll secret and Telegram receives the nonce via a bot deep link.
CREATE TABLE login_requests (
  id          TEXT PRIMARY KEY,
  poll_hash   TEXT NOT NULL UNIQUE,
  nonce_hash  TEXT NOT NULL UNIQUE,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'consumed')),
  user_id     TEXT,
  username    TEXT,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  consumed_at INTEGER
);
