import { z } from 'zod';

const EMAIL_RE = /^[^\s@/]+@[^\s@/]+\.[^\s@/]{2,}$/;

export const emailSchema = z.string().trim().toLowerCase().max(254).regex(EMAIL_RE, 'Enter a valid email address');

export const RegisterSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Display name must be at least 2 characters')
    .max(32, 'Display name must be at most 32 characters')
    .regex(/^[\p{L}\p{N} ._'-]+$/u, 'Display name contains unsupported characters'),
  email: emailSchema,
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password is too long')
    .regex(/[A-Za-z]/, 'Password must contain a letter')
    .regex(/\d/, 'Password must contain a number'),
  acceptTerms: z.literal(true, { error: 'Please accept the terms to continue' }),
});

export const LoginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password').max(128),
});

export const symbolSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{2,12}$/, 'Invalid symbol');

const positive = z.number().positive().max(1e12);

export const OrderSchema = z.object({
  symbol: symbolSchema,
  side: z.enum(['buy', 'sell']),
  type: z.enum(['market', 'limit', 'stop_limit']),
  qty: positive.optional(),
  quoteQty: positive.optional(),
  reviewedMid: positive.optional(),
  reviewedFee: z.number().nonnegative().optional(),
  price: positive.optional(),
  stopPrice: positive.optional(),
});

export const WatchlistSchema = z.object({ symbol: symbolSchema, on: z.boolean() });

export const AlertSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('add'), symbol: symbolSchema, condition: z.enum(['above', 'below']), price: positive }),
  z.object({ action: z.literal('remove'), id: z.string().min(1).max(80) }),
  z.object({ action: z.literal('trigger'), id: z.string().min(1).max(80) }),
]);

export const AdjustmentSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('shift'),
    symbol: symbolSchema,
    targetPrice: positive,
    note: z.string().max(300).optional(),
    publicNote: z.string().max(300).optional(),
  }),
  z.object({
    kind: z.literal('glide'),
    symbol: symbolSchema,
    targetPrice: positive,
    durationMinutes: z
      .number()
      .int()
      .min(1)
      .max(60 * 24 * 90),
    note: z.string().max(300).optional(),
    publicNote: z.string().max(300).optional(),
  }),
  z.object({
    kind: z.literal('correction'),
    symbol: symbolSchema,
    from: z.number().int().positive(),
    to: z.number().int().positive(),
    percent: z.number().min(-95).max(1000),
    note: z.string().max(300).optional(),
    publicNote: z.string().max(300).optional(),
  }),
  z.object({
    kind: z.literal('volatility'),
    symbol: symbolSchema,
    multiplier: z.number().min(0).max(10),
    durationMinutes: z
      .number()
      .int()
      .min(1)
      .max(60 * 24 * 365)
      .optional(),
    note: z.string().max(300).optional(),
    publicNote: z.string().max(300).optional(),
  }),
]);

export const categorySchema = z.enum([
  'llm',
  'image',
  'video',
  'audio',
  'code',
  'agent',
  'assistant',
  'science',
  'robotics',
  'framework',
  'research',
  'legacy',
]);

export const AssetPatchSchema = z.object({
  symbol: symbolSchema,
  patch: z.object({
    name: z.string().trim().min(1).max(60).optional(),
    desc: z.string().trim().min(1).max(300).optional(),
    category: categorySchema.optional(),
    base: z.number().positive().max(1e6).optional(),
    vol: z.number().min(0.001).max(0.5).optional(),
    elasticity: z.number().min(0.1).max(3).optional(),
    hype: z.number().min(1).max(100).optional(),
    halted: z.boolean().optional(),
    hidden: z.boolean().optional(),
  }),
});

export const ListingSchema = z.object({
  symbol: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,10}$/, 'Symbol must be 2–10 letters or digits'),
  name: z.string().trim().min(1).max(60),
  org: z.string().trim().min(1).max(80),
  released: z.string().regex(/^\d{4}(-\d{2}(-\d{2})?)?$/, 'Use YYYY, YYYY-MM or YYYY-MM-DD'),
  category: categorySchema,
  kind: z.enum(['model', 'product', 'milestone', 'framework']),
  open: z.boolean().optional(),
  desc: z.string().trim().min(1).max(300),
  hype: z.number().min(1).max(100),
  base: z.number().positive().max(1e6).optional(),
  aliases: z.array(z.string().trim().min(3).max(40)).max(10).optional(),
});

export const SettingsSchema = z.object({
  feeRate: z.number().min(0).max(0.05).optional(),
  startingBalance: z.number().min(10).max(10_000_000).optional(),
  minOrderGBP: z.number().min(0.01).max(10_000).optional(),
  tradingHalted: z.boolean().optional(),
  newsImpact: z.boolean().optional(),
  announcement: z.object({ text: z.string().max(400), level: z.enum(['info', 'warn']), active: z.boolean() }).optional(),
  disabledNewsSources: z.array(z.string().max(40)).max(100).optional(),
});

export const UserActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('credit'), amount: z.number().positive().max(10_000_000), note: z.string().max(300).optional() }),
  z.object({ action: z.literal('debit'), amount: z.number().positive().max(10_000_000), note: z.string().max(300).optional() }),
  z.object({ action: z.literal('reset') }),
  z.object({ action: z.literal('suspend'), note: z.string().max(300).optional() }),
  z.object({ action: z.literal('activate') }),
  z.object({ action: z.literal('makeAdmin') }),
  z.object({ action: z.literal('removeAdmin') }),
  z.object({ action: z.literal('logoutAll') }),
]);
