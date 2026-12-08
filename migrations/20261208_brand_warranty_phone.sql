-- brand-warranty-phone-v1 (08/12/2026): garantia da marca para celulares e tablets.
-- NULL = celulares e tablets usam brands.warranty_days (padrão). Nenhum valor existente muda.
-- Idempotente: só cria a coluna se ela ainda não existir (MySQL 8 não tem ADD COLUMN IF NOT EXISTS).
SET @brand_phone_col := (SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'brands' AND COLUMN_NAME = 'warranty_days_phone');
SET @brand_phone_sql := IF(@brand_phone_col = 0,
  'ALTER TABLE brands ADD COLUMN warranty_days_phone INT NULL DEFAULT NULL AFTER warranty_days',
  'SELECT ''warranty_days_phone ja existe''');
PREPARE brand_phone_stmt FROM @brand_phone_sql;
EXECUTE brand_phone_stmt;
DEALLOCATE PREPARE brand_phone_stmt;
