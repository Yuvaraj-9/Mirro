-- Day 4 performance indexes for Version History, Comments, and Notifications
CREATE INDEX IF NOT EXISTS idx_comments_board_created_at
    ON comments(board_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_read_created_at
    ON notifications(user_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_board_versions_board_created_at
    ON board_versions(board_id, created_at DESC);
