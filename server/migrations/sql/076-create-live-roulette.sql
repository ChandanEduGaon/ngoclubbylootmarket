-- Live Casino: Roulette (European, single zero). Server-run shared rounds; see
-- server/src/services/rouletteService.js and server/src/utils/rouletteRules.js.

-- Allow 'roulette' in the shared game history (latest full list: migration 075).
ALTER TABLE game_bets
  MODIFY COLUMN game_type ENUM('coin_flip', 'dice_roll', 'lucky_spin', 'balloon_pop', 'dragon_tower', 'ice_field', 'arrow_roulette', 'egg_hatch', 'fuse', 'mutka_king', 'uno_king', 'shuffle_card', 'crash', 'options', 'limbo', 'roulette') NOT NULL;

-- One row per round. server_seed stays secret until the wheel spins; seed_hash
-- (SHA-256 of server_seed) is published when betting opens, so the winning number
-- (derived from the seed and the round id) is provably fixed before any bet.
CREATE TABLE IF NOT EXISTS roulette_rounds (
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
  INDEX idx_roulette_status (status),
  INDEX idx_roulette_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per player per table position per round (chips on the same spot add up).
CREATE TABLE IF NOT EXISTS roulette_bets (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  round_id     INT NOT NULL,
  user_id      INT NOT NULL,
  bet_key      VARCHAR(40) NOT NULL,
  amount       DECIMAL(15,2) NOT NULL,
  status       ENUM('active', 'won', 'lost', 'refunded') NOT NULL DEFAULT 'active',
  win_amount   DECIMAL(15,2) NOT NULL DEFAULT 0,
  created_at   TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  settled_at   DATETIME(3) NULL,
  UNIQUE KEY uq_roulette_position (round_id, user_id, bet_key),
  INDEX idx_roulette_bets_user (user_id, created_at),
  INDEX idx_roulette_bets_round_status (round_id, status),
  FOREIGN KEY (round_id) REFERENCES roulette_rounds(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
