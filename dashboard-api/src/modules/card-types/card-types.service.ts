import type { Locale } from "@/config/constants";
import { isUniqueViolation } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { localized } from "@/lib/locale";
import { isUuid } from "@/utils/validation";
import {
  deleteCardType,
  findCardTypeById,
  findCardTypeByKey,
  insertCardType,
  listCardTypes,
  updateCardType,
} from "./card-types.repository";
import type { CardType, CardTypeRow } from "./card-types.types";
import type { CreateCardTypeBody, UpdateCardTypeBody } from "./card-types.validation";

const notFound = () => new AppError("CARD_TYPE_NOT_FOUND", "Card type not found");

export function presentCardType(row: CardTypeRow, locale: Locale): CardType {
  const r = row as unknown as Record<string, unknown>;
  return {
    id: row.id,
    key: row.key,
    name: localized(r, "name", locale),
    description: localized(r, "description", locale),
    nameEn: row.name_en,
    nameAr: row.name_ar,
    descriptionEn: row.description_en,
    descriptionAr: row.description_ar,
    price: Number(row.price),
    isActive: row.is_active,
    sortOrder: row.sort_order,
    memberCount: row.member_count,
    requestCount: row.request_count,
  };
}

/** "Gold Plus" -> "gold-plus" */
function keyFromName(name: string) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return slug || `type-${Date.now().toString(36)}`;
}

export async function getCardTypes(locale: Locale, includeInactive: boolean) {
  return (await listCardTypes({ includeInactive })).map((row) => presentCardType(row, locale));
}

/** The active card type with this key, for new card requests. */
export async function requireActiveCardType(key: string) {
  const row = await findCardTypeByKey(key);
  if (!row || !row.is_active) throw new AppError("CARD_TYPE_NOT_FOUND", "Card type not found or inactive");
  return row;
}

export async function addCardType(input: CreateCardTypeBody, locale: Locale) {
  const key = input.key ?? keyFromName(input.nameEn);
  try {
    const id = await insertCardType({ ...input, key });
    return presentCardType((await findCardTypeById(id))!, locale);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("CARD_TYPE_ALREADY_EXISTS", "A card type with this key already exists");
    throw error;
  }
}

export async function editCardType(id: string, changes: UpdateCardTypeBody, locale: Locale) {
  if (!isUuid(id) || !(await findCardTypeById(id))) throw notFound();
  await updateCardType(id, changes);
  return presentCardType((await findCardTypeById(id))!, locale);
}

export async function removeCardType(id: string) {
  const row = isUuid(id) ? await findCardTypeById(id) : null;
  if (!row) throw notFound();
  // Members and card requests point at the key; deleting would orphan them
  if (row.member_count > 0 || row.request_count > 0) {
    throw new AppError("CARD_TYPE_IN_USE", "This card type is used by members or card requests. Deactivate it instead.");
  }
  await deleteCardType(id);
  return { id };
}
