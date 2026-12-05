-- Options Trade: server-authoritative live price; players predict Up / Down over a fixed duration.
-- See server/src/services/optionsService.js. (Replaces the removed Invest feature; the old
-- investments tables and ledger rows are kept for history: no DROP here.)

-- Allow 'options' in the shared game history (latest full list: migration 073).
ALTER TABLE game_bets
  MODIFY COLUMN game_type ENUM('coin_flip', 'dice_roll', 'lucky_spin', 'balloon_pop', 'dragon_tower', 'ice_field', 'arrow_roulette', 'egg_hatch', 'fuse', 'mutka_king', 'uno_king', 'shuffle_card', 'crash', 'options') NOT NULL;

-- One row per trade. entry/expiry are tick sequence numbers of the server price feed:
-- entry = the latest tick when the trade was accepted, expiry = entry + duration / tick length.
CREATE TABLE IF NOT EXISTS options_trades (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  user_id       INT NOT NULL,
  direction     ENUM('up', 'down') NOT NULL,
  amount        DECIMAL(15,2) NOT NULL,
  duration_s    SMALLINT NOT NULL,
  payout        DECIMAL(6,3) NOT NULL,
  entry_seq     BIGINT NOT NULL,
  expiry_seq    BIGINT NOT NULL,
  entry_price   DECIMAL(18,4) NOT NULL,
  exit_price    DECIMAL(18,4) NULL,
  entry_at      DATETIME(3) NOT NULL,
  expiry_at     DATETIME(3) NOT NULL,
  status        ENUM('open', 'won', 'lost', 'tie', 'refunded') NOT NULL DEFAULT 'open',
  win_amount    DECIMAL(15,2) NOT NULL DEFAULT 0,
  created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  settled_at    DATETIME(3) NULL,
  INDEX idx_options_user (user_id, created_at),
  INDEX idx_options_status (status),
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- The Invest feature was removed: drop its daily cron schedule row so it no longer lists in admin.
DELETE FROM job_schedule WHERE job_name = 'daily_invest_returns';
