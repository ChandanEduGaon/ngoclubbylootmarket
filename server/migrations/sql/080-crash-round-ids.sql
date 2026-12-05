-- Sky Jet round ids: YYYYMMDD + game code 12 + 4-digit daily sequence (server/src/utils/roundId.js),
-- e.g. 20261205120001. The numeric id stays the internal key (bets reference it); period_id is what
-- players see and what the crash point is derived from. Rounds from before this keep NULL.

ALTER TABLE crash_rounds
  ADD COLUMN period_id VARCHAR(20) NULL AFTER id,
  ADD UNIQUE KEY uq_crash_period (period_id);
