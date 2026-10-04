import { z } from "zod";
import type { Locale } from "@/config/constants";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";

// How long an offer stays blocked for a member after they redeem it, per card type. Every card type
// has a rule (a new card type gets 1 month automatically). 0 = can be redeemed again straight away.
// A change applies to redemptions from then on.

const manage = { permission: "redemptionRules.manage" };

const ruleBody = z.object({
  amount: z.number().int().min(0, "0 or more").max(365),
  unit: z.enum(["day", "week", "month", "year"]),
});

type Row = { key: string; name_en: string; name_ar: string; is_active: boolean; block_amount: number; block_unit: string; updated_at: Date; updated_by_name: string | null };

const SELECT = `
  SELECT t.key, t.name_en, t.name_ar, t.is_active, r.block_amount, r.block_unit, r.updated_at, u.name AS updated_by_name
  FROM card_types t JOIN redemption_rules r ON r.card_type_key = t.key LEFT JOIN users u ON u.id = r.updated_by`;

const present = (r: Row, locale: Locale) => ({
  cardType: { key: r.key, name: locale === "ar" ? r.name_ar || r.name_en : r.name_en, isActive: r.is_active },
  /** Blocked for `amount` `unit`s after redeeming (0 = not blocked) */
  amount: r.block_amount,
  /** day | week | month | year */
  unit: r.block_unit,
  updatedAt: r.updated_at.toISOString(),
  updatedBy: r.updated_by_name,
});

// GET /api/v1/redemption-rules -> { items: [{ cardType, amount, unit, updatedAt, updatedBy }] }
export const list = route(async ({ locale }) => {
  // Any card type without a rule yet (made before rules existed) gets the default
  await queryOne(`INSERT INTO redemption_rules (card_type_key) SELECT key FROM card_types ON CONFLICT DO NOTHING`);
  const rows = await queryRows<Row>(`${SELECT} ORDER BY t.is_active DESC, t.sort_order, t.name_en`);
  return ok({ items: rows.map((r) => present(r, locale)) });
}, manage);

// PUT /api/v1/redemption-rules/:cardTypeKey { amount, unit }
export const update = route<{ key: string }>(async ({ req, params, user, locale }) => {
  const body = await parseBody(req, ruleBody);
  const row = await queryOne<{ card_type_key: string }>(
    `INSERT INTO redemption_rules (card_type_key, block_amount, block_unit, updated_by)
     SELECT key, $2, $3, $4 FROM card_types WHERE key = $1
     ON CONFLICT (card_type_key) DO UPDATE SET block_amount = EXCLUDED.block_amount, block_unit = EXCLUDED.block_unit, updated_by = EXCLUDED.updated_by
     RETURNING card_type_key`,
    [params.key, body.amount, body.unit, user.id],
  );
  if (!row) throw new AppError("CARD_TYPE_NOT_FOUND", "Card type not found");
  return ok(present((await queryOne<Row>(`${SELECT} WHERE t.key = $1`, [params.key]))!, locale));
}, manage);
