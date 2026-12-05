-- Public account ID shown to users: registration year + 5-digit yearly
-- sequence, e.g. 202600001. The internal users.id primary key is unchanged
-- (it is referenced by many tables); account_id is display/lookup only.

-- One counter row per year; new IDs are taken atomically from here
-- (see server/src/utils/accountId.js).
CREATE TABLE IF NOT EXISTS account_id_counters (
    year SMALLINT UNSIGNED NOT NULL PRIMARY KEY,
    last_seq INT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE users
  ADD COLUMN account_id VARCHAR(20) NULL DEFAULT NULL AFTER id,
  ADD UNIQUE INDEX idx_account_id (account_id);

-- Backfill existing users: numbered in signup order within their signup year.
-- (User variables instead of ROW_NUMBER() so this also runs on MySQL 5.7.)
SET @acc_year := 0;
SET @acc_seq := 0;
UPDATE users
SET account_id = CONCAT(
      YEAR(created_at),
      LPAD(
        (@acc_seq := IF(@acc_year = YEAR(created_at), @acc_seq + 1, 1 + 0 * (@acc_year := YEAR(created_at)))),
        5, '0'
      )
    )
WHERE account_id IS NULL
ORDER BY created_at, id;

-- Start each year's counter after the highest number already used.
INSERT INTO account_id_counters (year, last_seq)
SELECT t.yr, t.max_seq FROM (
  SELECT CAST(LEFT(account_id, 4) AS UNSIGNED) AS yr,
         MAX(CAST(SUBSTRING(account_id, 5) AS UNSIGNED)) AS max_seq
  FROM users
  WHERE account_id IS NOT NULL
  GROUP BY CAST(LEFT(account_id, 4) AS UNSIGNED)
) AS t
ON DUPLICATE KEY UPDATE last_seq = GREATEST(last_seq, t.max_seq);
