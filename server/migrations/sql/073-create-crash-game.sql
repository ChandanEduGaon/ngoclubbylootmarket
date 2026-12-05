-- Crash game ("Sky Jet"): server-authoritative rounds where a multiplier
-- climbs until a pre-committed crash point. See server/src/services/crashService.js.

-- Allow 'crash' in the shared game history (latest full list: migration 050).
ALTER TABLE game_bets
  MODIFY COLUMN game_type ENUM('coin_flip', 'dice_roll', 'lucky_spin', 'balloon_pop', 'dragon_tower', 'ice_field', 'arrow_roulette', 'egg_hatch', 'fuse', 'mutka_king', 'uno_king', 'shuffle_card', 'crash') NOT NULL;

-- One row per round. server_seed is secret until the round crashes; seed_hash
-- (SHA-256 of server_seed) is published before betting so players can verify
-- the crash point was fixed in advance.
CREATE TABLE IF NOT EXISTS crash_rounds (
  id               INT AUTO_INCREMENT PRIMARY KEY,
  seed_hash        CHAR(64) NOT NULL,
  server_seed      CHAR(64) NOT NULL,
  crash_point      DECIMAL(10,2) NOT NULL,
  status           ENUM('betting', 'running', 'crashed', 'cancelled') NOT NULL DEFAULT 'betting',
  betting_ends_at  DATETIME(3) NOT NULL,
  started_at       DATETIME(3) NULL,
  crashed_at       DATETIME(3) NULL,
  total_wager      DECIMAL(15,2) NOT NULL DEFAULT 0,
  total_payout     DECIMAL(15,2) NOT NULL DEFAULT 0,
  bet_count        INT NOT NULL DEFAULT 0,
  created_at       TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_crash_status (status),
  INDEX idx_crash_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- One row per bet. slot = which of the two bet panels (0/1) placed it.
CREATE TABLE IF NOT EXISTS crash_bets (
  id                  INT AUTO_INCREMENT PRIMARY KEY,
  round_id            INT NOT NULL,
  user_id             INT NOT NULL,
  slot                TINYINT NOT NULL DEFAULT 0,
  amount              DECIMAL(15,2) NOT NULL,
  auto_cashout        DECIMAL(10,2) NULL,
  status              ENUM('active', 'cashed', 'lost', 'refunded') NOT NULL DEFAULT 'active',
  cashout_multiplier  DECIMAL(10,2) NULL,
  win_amount          DECIMAL(15,2) NOT NULL DEFAULT 0,
  created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  settled_at          DATETIME(3) NULL,
  -- Not UNIQUE: a cancelled (refunded) bet stays on record and the player may
  -- bet again in the same slot. "One active bet per slot" is enforced in
  -- crashService.placeBet inside the user-row lock.
  INDEX idx_round_user_slot (round_id, user_id, slot),
  INDEX idx_crash_bets_user (user_id, created_at),
  INDEX idx_crash_bets_round_status (round_id, status),
  FOREIGN KEY (round_id) REFERENCES crash_rounds(id),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
