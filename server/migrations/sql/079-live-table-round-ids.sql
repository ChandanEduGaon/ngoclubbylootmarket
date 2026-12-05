-- Round ids for the Live Casino tables: YYYYMMDD + game code + 4-digit daily sequence
-- (server/src/utils/roundId.js: Big Six 10, Roulette 11), e.g. 20261205100001.
-- The numeric id stays the internal key (bets reference it); period_id is what players see and
-- what the fairness draw uses. Rounds from before this migration keep period_id NULL.

ALTER TABLE roulette_rounds
  ADD COLUMN period_id VARCHAR(20) NULL AFTER id,
  ADD UNIQUE KEY uq_roulette_period (period_id);

ALTER TABLE bigsix_rounds
  ADD COLUMN period_id VARCHAR(20) NULL AFTER id,
  ADD UNIQUE KEY uq_bigsix_period (period_id);
