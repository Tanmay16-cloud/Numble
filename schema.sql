CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY, email text UNIQUE NOT NULL, display_name text NOT NULL,
 password_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
 token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rooms (
 id text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL, starts_at timestamptz,
 questions jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS participants (
 room_id text NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 score integer NOT NULL DEFAULT 0, correct integer NOT NULL DEFAULT 0,
 wrong integer NOT NULL DEFAULT 0, question_index integer NOT NULL DEFAULT 0,
 PRIMARY KEY(room_id,user_id)
);
CREATE TABLE IF NOT EXISTS actions (
 room_id text NOT NULL, user_id uuid NOT NULL, action_id text NOT NULL,
 question_index integer NOT NULL, response jsonb NOT NULL,
 PRIMARY KEY(room_id,user_id,action_id),
 UNIQUE(room_id,user_id,question_index),
 FOREIGN KEY(room_id,user_id) REFERENCES participants(room_id,user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS rooms_expiry ON rooms(expires_at);

