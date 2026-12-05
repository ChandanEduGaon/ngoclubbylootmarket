-- Limbo: instant game (pick a target multiplier, the server draws a result; win if result >= target).
-- See playLimbo in server/src/services/gameService.js. Allow 'limbo' in the shared game history
-- (latest full list: migration 074).
ALTER TABLE game_bets
  MODIFY COLUMN game_type ENUM('coin_flip', 'dice_roll', 'lucky_spin', 'balloon_pop', 'dragon_tower', 'ice_field', 'arrow_roulette', 'egg_hatch', 'fuse', 'mutka_king', 'uno_king', 'shuffle_card', 'crash', 'options', 'limbo') NOT NULL;
