ALTER TABLE public.warehouses
  ADD COLUMN IF NOT EXISTS vat_rate_lock_version INTEGER NOT NULL DEFAULT 0;
