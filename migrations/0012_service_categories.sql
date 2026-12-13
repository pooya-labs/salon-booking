-- Preserve the service category entered in the existing owner workspace.
ALTER TABLE services ADD COLUMN category TEXT NOT NULL DEFAULT 'عمومی';
