-- Migration: SEO / social-share metadata for websites
-- (also applied automatically on backend startup by ensureWebsiteMetaSchema)

ALTER TABLE websites
    ADD COLUMN meta_description VARCHAR(320) NULL,
    ADD COLUMN meta_keywords VARCHAR(500) NULL,
    ADD COLUMN og_image VARCHAR(512) NULL,
    ADD COLUMN favicon_url VARCHAR(512) NULL,
    ADD COLUMN theme_color VARCHAR(9) NULL,
    ADD COLUMN lang VARCHAR(12) NOT NULL DEFAULT 'en',
    ADD COLUMN noindex TINYINT(1) NOT NULL DEFAULT 0;
