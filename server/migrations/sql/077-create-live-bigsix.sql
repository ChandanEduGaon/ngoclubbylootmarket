-- Live Casino: Big Six wheel. Server-run shared rounds on the live-table engine; see
-- server/src/services/bigsixService.js, liveTableService.js and server/src/utils/bigsixRules.js.
-- Same table shape as roulette (migration 076); result = winning segment index 0–53.

-- Allow 'big_six' in the shared game history (latest full list: migration 076).
ALTER TABLE game_bets
  MODIFY COLUMN game_type ENUM('coin_flip', 'dice_roll', 'lucky_spin', 'balloon_pop', 'dragon_tower', 'ice_field', 'arrow_roulette', 'egg_hatch', 'fuse', 'mutka_king', 'uno_king', 'shuffle_card', 'crash', 'options', 'limbo', 'roulette', 'big_six') NOT NULL;

CREATE TABLE IF NOT EXISTS bigsix_rounds (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  seed_hash        CHAR(64) NOT NULL,
  server_seed      CHAR(64) NOT NULL,
  result           TINYINT NULL,
  anim_seed        INT UNSIGNED NOT NULL DEFAULT 0,
  status           ENUM('betting', 'spinning', 'settled', 'cancelled') NOT NULL DEFAULT 'betting',
  betting_ends_at  DATETIME(3) NOT NULL,
  spin_started_at  DATETIME(3) NULL,
  settled_at       DATETIME(3) NULL,
  total_wager      DECIMAL(15,2) NOT NULL DEFAULT 0,
  total_payout     DECIMAL(15,2) NOT NULL DEFAULT 0,
  player_count     INT NOT NULL DEFAULT 0,
  created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_bigsix_status (status),
  INDEX idx_bigsix_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS bigsix_bets (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  round_id     INT NOT NULL,
  user_id      INT NOT NULL,
  bet_key      VARCHAR(40) NOT NULL,
  amount       DECIMAL(15,2) NOT NULL,
  status       ENUM('active', 'won', 'lost', 'refunded') NOT NULL DEFAULT 'active',
  win_amount   DECIMAL(15,2) NOT NULL DEFAULT 0,
  created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  settled_at   DATETIME(3) NULL,
  UNIQUE KEY uq_bigsix_position (round_id, user_id, bet_key),
  INDEX idx_bigsix_bets_user (user_id, created_at),
  INDEX idx_bigsix_bets_round_status (round_id, status),
  FOREIGN KEY (round_id) REFERENCES bigsix_rounds(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
