-- Live Casino: Jewels slot (5 × 3, 20 lines). Every spin is drawn and settled by the server
-- (server/src/services/jewelsService.js, maths in server/src/utils/jewelsRules.js).

-- Allow 'jewels' in the shared game history (latest full list: migration 077).
ALTER TABLE game_bets
  MODIFY COLUMN game_type ENUM('coin_flip', 'dice_roll', 'lucky_spin', 'balloon_pop', 'dragon_tower', 'ice_field', 'arrow_roulette', 'egg_hatch', 'fuse', 'mutka_king', 'uno_king', 'shuffle_card', 'crash', 'options', 'limbo', 'roulette', 'big_six', 'jewels') NOT NULL;

-- Free spins a player has won and not played yet (one row per player). They are owed money:
-- the server plays them at the bet that triggered them, so they survive a reload or a restart.
CREATE TABLE IF NOT EXISTS jewels_sessions (
  user_id         INT PRIMARY KEY,
  free_remaining  INT NOT NULL DEFAULT 0,
  free_total      INT NOT NULL DEFAULT 0,
  free_played     INT NOT NULL DEFAULT 0,
  free_bet        DECIMAL(15,2) NOT NULL DEFAULT 0,
  free_win        DECIMAL(15,2) NOT NULL DEFAULT 0,
  updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
