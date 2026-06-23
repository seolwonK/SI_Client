import { z } from "zod";

export const quoteBreakdownItem = z.object({
  label: z.string().min(1).max(200),
  hours: z.number().min(0),
  unitPrice: z.number().min(0),
});
export type QuoteBreakdownItem = z.infer<typeof quoteBreakdownItem>;

export const quoteCreateInput = z.object({
  requestId: z.string().uuid(),
  estimatedHours: z.number().min(0),
  amount: z.number().min(0),
  currency: z.string().default("KRW"),
  breakdown: z.array(quoteBreakdownItem).default([]),
  validUntilDays: z.number().int().min(1).max(365).optional(),
});
export type QuoteCreateInput = z.infer<typeof quoteCreateInput>;

export const quoteDecideInput = z.object({
  quoteId: z.string().uuid(),
  decision: z.enum(["APPROVED", "REJECTED"]),
});
export type QuoteDecideInput = z.infer<typeof quoteDecideInput>;
