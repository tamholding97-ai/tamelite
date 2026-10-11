import { z } from "zod";
import type { Locale } from "@/config/constants";
import { queryOne, queryRows } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ok } from "@/lib/response";
import { parseBody, route } from "@/middleware/route";
import { picturesFor } from "@/modules/attachments/attachments.service";

// Card Design: how the app draws each physical card type's card. The card type's artwork (front and
// back pictures, uploaded here or in Card Types) is the background; the layout places the holder's
// name, card number and expiry on the front and the QR on the back, on an 816 x 514 card (the app
// scales it). Every paid card type has one (migration 073 and its triggers); free card types have no
// physical card. `version` goes up when the layout or the artwork changes.

const manage = { permission: "cardTypes.manage" };
const WIDTH = 816;
const HEIGHT = 514;

const color = z.string().regex(/^#[0-9A-Fa-f]{6}$/, "A colour like #F7ECDE");
const x = z.number().min(0).max(WIDTH);
const y = z.number().min(0).max(HEIGHT);
const text = {
  x,
  y,
  fontSize: z.number().min(6).max(120),
  letterSpacing: z.number().min(-10).max(40).optional(),
  fontWeight: z.number().int().min(100).max(900).multipleOf(100, "100, 200 ... 900"),
  color,
};

// Where a member's own photo goes on a side: in this window, with the artwork around it (null / missing:
// the photo fills the whole side, replacing the artwork)
const photoWindow = z
  .object({
    x,
    y,
    width: z.number().min(40).max(WIDTH),
    height: z.number().min(40).max(HEIGHT),
    cornerRadius: z.number().min(0).max(200),
  })
  .refine((w) => w.x + w.width <= WIDTH && w.y + w.height <= HEIGHT, "The photo window must fit on the card")
  .nullable()
  .optional();

const layoutBody = z.object({
  layout: z.object({
    canvas: z.object({ width: z.literal(WIDTH), height: z.literal(HEIGHT) }).default({ width: WIDTH, height: HEIGHT }),
    front: z.object({
      holderName: z.object({ ...text, maxWidth: z.number().min(40).max(WIDTH).optional(), uppercase: z.boolean() }),
      // groupBy: digits per group ("9010 0000 0017" = 4); 0 = no spaces
      cardNumber: z.object({ ...text, groupBy: z.number().int().min(0).max(8) }),
      expiry: z.object({ ...text, format: z.literal("MM/YY") }),
      photoWindow,
    }),
    back: z.object({
      qr: z
        .object({
          x,
          y,
          size: z.number().min(60).max(HEIGHT),
          background: color,
          cornerRadius: z.number().min(0).max(100),
          padding: z.number().min(0).max(60),
        })
        .refine((qr) => qr.x + qr.size <= WIDTH && qr.y + qr.size <= HEIGHT, "The QR must fit on the card"),
      photoWindow,
    }),
  }),
});

type Row = {
  id: string;
  key: string;
  name_en: string;
  name_ar: string;
  is_active: boolean;
  version: number;
  layout: unknown;
  updated_at: Date;
  updated_by_name: string | null;
};

const SELECT = `
  SELECT t.id, t.key, t.name_en, t.name_ar, t.is_active, c.version, c.layout, c.updated_at, u.name AS updated_by_name
  FROM card_types t JOIN card_templates c ON c.card_type_key = t.key LEFT JOIN users u ON u.id = c.updated_by
  WHERE NOT t.is_free`;

async function present(rows: Row[], locale: Locale) {
  const art = await picturesFor(
    "card_type",
    rows.map((r) => r.id),
  );
  return rows.map((r) => ({
    cardType: { id: r.id, key: r.key, name: locale === "ar" ? r.name_ar || r.name_en : r.name_en, isActive: r.is_active },
    /** Goes up when the layout or the artwork changes */
    version: r.version,
    /** { canvas: { width: 816, height: 514 }, front: { holderName, cardNumber, expiry }, back: { qr } } */
    layout: r.layout,
    /** The card's default artwork ({ id, urls }), or null until uploaded (POST /attachments, ownerType card_type) */
    frontImage: art.get(r.id)?.card_front ?? null,
    backImage: art.get(r.id)?.card_back ?? null,
    /** The fixed details (logo, labels, the back's texts) as a transparent picture per side, drawn over the
     *  background - the artwork or the member's own photo - so they stay on every card; null: none */
    frontOverlay: art.get(r.id)?.card_front_overlay ?? null,
    backOverlay: art.get(r.id)?.card_back_overlay ?? null,
    updatedAt: r.updated_at.toISOString(),
    updatedBy: r.updated_by_name,
  }));
}

async function findOne(key: string, locale: Locale) {
  const rows = await queryRows<Row>(`${SELECT} AND t.key = $1`, [key]);
  if (!rows.length) throw new AppError("CARD_TEMPLATE_NOT_FOUND", "This card type has no card design (free cards have no physical card)");
  return (await present(rows, locale))[0];
}

// GET /api/v1/card-templates -> { items: [{ cardType, version, layout, frontImage, backImage, updatedAt, updatedBy }] }
// Every paid card type, the active ones first.
export const list = route(async ({ locale }) => {
  const rows = await queryRows<Row>(`${SELECT} ORDER BY t.is_active DESC, t.priority, t.name_en`);
  return ok({ items: await present(rows, locale) });
}, manage);

// PUT /api/v1/card-templates/:cardTypeKey { layout } -> the template (version + 1 when the layout changed)
export const update = route<{ key: string }>(async ({ req, params, user, locale }) => {
  const { layout } = await parseBody(req, layoutBody);
  const json = JSON.stringify(layout);
  const row = await queryOne<{ card_type_key: string }>(
    `UPDATE card_templates c SET layout = $2::jsonb, updated_by = $3,
            version = CASE WHEN c.layout IS DISTINCT FROM $2::jsonb THEN c.version + 1 ELSE c.version END
     FROM card_types t WHERE c.card_type_key = $1 AND t.key = c.card_type_key AND NOT t.is_free
     RETURNING c.card_type_key`,
    [params.key, json, user.id],
  );
  if (!row) throw new AppError("CARD_TEMPLATE_NOT_FOUND", "This card type has no card design (free cards have no physical card)");
  return ok(await findOne(params.key, locale));
}, manage);

// POST /api/v1/card-templates/:cardTypeKey/reset -> the template with the default layout and colours again
export const reset = route<{ key: string }>(async ({ params, user, locale }) => {
  const row = await queryOne<{ card_type_key: string }>(
    `UPDATE card_templates c SET layout = DEFAULT, updated_by = $2, version = c.version + 1
     FROM card_types t WHERE c.card_type_key = $1 AND t.key = c.card_type_key AND NOT t.is_free
     RETURNING c.card_type_key`,
    [params.key, user.id],
  );
  if (!row) throw new AppError("CARD_TEMPLATE_NOT_FOUND", "This card type has no card design (free cards have no physical card)");
  return ok(await findOne(params.key, locale));
}, manage);
