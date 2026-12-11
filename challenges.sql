CREATE TABLE IF NOT EXISTS challenge_rooms (
 id text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '30 minutes',
 starts_at timestamptz, game jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS challenge_players (
 room_id text NOT NULL REFERENCES challenge_rooms(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 state jsonb NOT NULL, version integer NOT NULL DEFAULT 0,
 PRIMARY KEY(room_id,user_id)
);
CREATE TABLE IF NOT EXISTS challenge_actions (
 room_id text NOT NULL, user_id uuid NOT NULL, action_id text NOT NULL,
 version integer NOT NULL, response jsonb NOT NULL,
 PRIMARY KEY(room_id,user_id,action_id),
 UNIQUE(room_id,user_id,version),
 FOREIGN KEY(room_id,user_id) REFERENCES challenge_players(room_id,user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS challenge_rooms_expiry ON challenge_rooms(expires_at);

