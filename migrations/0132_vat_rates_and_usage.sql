CREATE TABLE IF NOT EXISTS public.vat_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_1c UUID,
  integration_status TEXT,
  name TEXT NOT NULL,
  rate NUMERIC(8, 4) NOT NULL CHECK (rate >= 0 AND rate <= 100),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP,
  created_by_id UUID REFERENCES public.users(id),
  updated_by_id UUID REFERENCES public.users(id),
  deleted_at TIMESTAMP,
  deleted_by_id UUID REFERENCES public.users(id)
);

CREATE UNIQUE INDEX IF NOT EXISTS vat_rates_id_1c_unique
  ON public.vat_rates(id_1c) WHERE id_1c IS NOT NULL;
CREATE INDEX IF NOT EXISTS vat_rates_name_idx ON public.vat_rates(name);
CREATE UNIQUE INDEX IF NOT EXISTS vat_rates_one_default_idx
  ON public.vat_rates(is_default)
  WHERE is_default = TRUE AND deleted_at IS NULL;

ALTER TABLE public.prices
  ADD COLUMN IF NOT EXISTS vat_rate_id UUID REFERENCES public.vat_rates(id);
ALTER TABLE public.opt
  ADD COLUMN IF NOT EXISTS purchase_vat_rate_id UUID REFERENCES public.vat_rates(id),
  ADD COLUMN IF NOT EXISTS purchase_vat_rate NUMERIC(8, 4),
  ADD COLUMN IF NOT EXISTS sale_vat_rate_id UUID REFERENCES public.vat_rates(id),
  ADD COLUMN IF NOT EXISTS sale_vat_rate NUMERIC(8, 4);
ALTER TABLE public.aircraft_refueling
  ADD COLUMN IF NOT EXISTS purchase_vat_rate_id UUID REFERENCES public.vat_rates(id),
  ADD COLUMN IF NOT EXISTS purchase_vat_rate NUMERIC(8, 4),
  ADD COLUMN IF NOT EXISTS sale_vat_rate_id UUID REFERENCES public.vat_rates(id),
  ADD COLUMN IF NOT EXISTS sale_vat_rate NUMERIC(8, 4);
ALTER TABLE public.transportation
  ADD COLUMN IF NOT EXISTS purchase_vat_rate_id UUID REFERENCES public.vat_rates(id),
  ADD COLUMN IF NOT EXISTS purchase_vat_rate NUMERIC(8, 4),
  ADD COLUMN IF NOT EXISTS sale_vat_rate_id UUID REFERENCES public.vat_rates(id),
  ADD COLUMN IF NOT EXISTS sale_vat_rate NUMERIC(8, 4);
ALTER TABLE public.refueling_abroad
  ADD COLUMN IF NOT EXISTS purchase_vat_rate_id UUID REFERENCES public.vat_rates(id),
  ADD COLUMN IF NOT EXISTS purchase_vat_rate NUMERIC(8, 4),
  ADD COLUMN IF NOT EXISTS sale_vat_rate_id UUID REFERENCES public.vat_rates(id),
  ADD COLUMN IF NOT EXISTS sale_vat_rate NUMERIC(8, 4),
  ADD COLUMN IF NOT EXISTS purchase_vat_amount_usd NUMERIC(15, 2),
  ADD COLUMN IF NOT EXISTS sale_vat_amount_usd NUMERIC(15, 2),
  ADD COLUMN IF NOT EXISTS purchase_vat_amount_rub NUMERIC(15, 2),
  ADD COLUMN IF NOT EXISTS sale_vat_amount_rub NUMERIC(15, 2);
ALTER TABLE public.opt
  ADD COLUMN IF NOT EXISTS purchase_vat_amount NUMERIC(15, 2),
  ADD COLUMN IF NOT EXISTS sale_vat_amount NUMERIC(15, 2);
ALTER TABLE public.aircraft_refueling
  ADD COLUMN IF NOT EXISTS purchase_vat_amount NUMERIC(15, 2),
  ADD COLUMN IF NOT EXISTS sale_vat_amount NUMERIC(15, 2);
ALTER TABLE public.transportation
  ADD COLUMN IF NOT EXISTS purchase_vat_amount NUMERIC(15, 2),
  ADD COLUMN IF NOT EXISTS sale_vat_amount NUMERIC(15, 2);
ALTER TABLE public.movement
  ADD COLUMN IF NOT EXISTS vat_rate_id UUID REFERENCES public.vat_rates(id),
  ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(8, 4),
  ADD COLUMN IF NOT EXISTS vat_per_tonne NUMERIC(22, 6);
ALTER TABLE public.warehouses
  ADD COLUMN IF NOT EXISTS average_vat_per_tonne NUMERIC(22, 6) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pvkj_average_vat_per_tonne NUMERIC(22, 6) NOT NULL DEFAULT 0;
ALTER TABLE public.warehouse_transactions
  ADD COLUMN IF NOT EXISTS vat_rate_id UUID REFERENCES public.vat_rates(id),
  ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(8, 4),
  ADD COLUMN IF NOT EXISTS vat_per_tonne NUMERIC(22, 6),
  ADD COLUMN IF NOT EXISTS average_vat_per_tonne_before NUMERIC(22, 6),
  ADD COLUMN IF NOT EXISTS average_vat_per_tonne_after NUMERIC(22, 6);
