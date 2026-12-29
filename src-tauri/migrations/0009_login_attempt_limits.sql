CREATE TABLE login_attempts (
    username_key TEXT PRIMARY KEY NOT NULL COLLATE NOCASE,
    failed_attempts INTEGER NOT NULL CHECK (failed_attempts BETWEEN 1 AND 5),
    window_started_at INTEGER NOT NULL,
    locked_until INTEGER
);

CREATE INDEX login_attempts_locked_until_idx ON login_attempts(locked_until);
CREATE INDEX login_attempts_window_started_idx ON login_attempts(window_started_at);
