-- Per-visit video view tracking for published websites
-- (also created on backend startup by ensureWebsiteVideoSchema)

CREATE TABLE IF NOT EXISTS website_video_views (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    website_id INT NOT NULL,
    session_id VARCHAR(64) NULL,
    visit_id VARCHAR(64) NOT NULL,
    video_hash CHAR(40) NOT NULL,
    video_src VARCHAR(500) NOT NULL,
    duration_seconds DECIMAL(10,1) NOT NULL DEFAULT 0,
    watched_seconds DECIMAL(10,1) NOT NULL DEFAULT 0,
    completed TINYINT(1) NOT NULL DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_visit_video (website_id, visit_id, video_hash),
    INDEX idx_wvv_site_time (website_id, created_at),
    INDEX idx_wvv_site_video (website_id, video_hash),
    FOREIGN KEY (website_id) REFERENCES websites(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
