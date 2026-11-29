const db = require('../config/database');

// Ensures the `media` table exists. Admin-uploaded images/videos that can be
// reused anywhere on the website by copying their URL.
async function ensureMediaSchema() {
  await db.pool.query(`
    CREATE TABLE IF NOT EXISTS media (
      id INT AUTO_INCREMENT PRIMARY KEY,
      title VARCHAR(160) NULL,
      type ENUM('image','video') NOT NULL,
      filename VARCHAR(255) NOT NULL,
      original_name VARCHAR(255) NULL,
      mime_type VARCHAR(100) NOT NULL,
      size_bytes BIGINT NOT NULL DEFAULT 0,
      path VARCHAR(512) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      INDEX idx_media_type (type)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
  // Added later: poster image path for videos (first frame, generated on upload).
  const [cols] = await db.pool.query(
    `SELECT COLUMN_NAME FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'media' AND COLUMN_NAME = 'poster_path'`
  );
  if (!cols.length) await db.pool.query('ALTER TABLE media ADD COLUMN poster_path VARCHAR(512) NULL');
}

module.exports = ensureMediaSchema;
