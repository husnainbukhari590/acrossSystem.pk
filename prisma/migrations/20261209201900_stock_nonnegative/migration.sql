-- Defence in depth: stock can never go negative, even if application code regresses.
ALTER TABLE "ProductVariant"
  ADD CONSTRAINT "ProductVariant_stockQty_nonneg" CHECK ("stockQty" >= 0);
