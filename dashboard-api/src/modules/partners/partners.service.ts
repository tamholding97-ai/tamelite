import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { picturesFor } from "@/modules/attachments/attachments.service";
import { isUuid } from "@/utils/validation";
import { listBranches } from "./branches.repository";
import { presentBranch } from "./branches.service";
import { findPartner, insertPartner, listPartners, partnerCounts, partnerOptions, updatePartner, type PartnerRow } from "./partners.repository";
import type { CreatePartnerBody, ListPartnersQuery, UpdatePartnerBody } from "./partners.validation";

// Partners: the shops, restaurants and venues that give the offers, each with its branches (map
// pins). Never deleted: "delete" makes a partner inactive, which hides its offers in the app.

const notFound = () => new AppError("PARTNER_NOT_FOUND", "Partner not found");
const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);

async function present(rows: PartnerRow[], locale: Locale) {
  const ids = rows.map((r) => r.id);
  const [pictures, branchRows] = await Promise.all([picturesFor("partner", ids), listBranches(ids)]);
  return rows.map((row) => ({
    id: row.id,
    name: pick(row.name_en, row.name_ar, locale),
    nameEn: row.name_en,
    nameAr: row.name_ar,
    /** Every branch (active and inactive), in order */
    branches: branchRows.filter((b) => b.partner_id === row.id).map((b) => presentBranch(b, locale)),
    phone: row.phone,
    email: row.email,
    isActive: row.status === "active",
    /** Active offers */
    offerCount: row.offer_count,
    logo: pictures.get(row.id)?.logo ?? null,
    cover: pictures.get(row.id)?.cover ?? null,
    createdAt: row.created_at.toISOString(),
  }));
}

export async function getPartners(filters: ListPartnersQuery, locale: Locale) {
  const [{ rows, total }, counts] = await Promise.all([listPartners(filters), partnerCounts()]);
  return { items: await present(rows, locale), total, page: filters.page, pageSize: filters.pageSize, counts };
}

/** Active partners with their active branches, for an offer's partner and branches. */
export async function getPartnerOptions(locale: Locale) {
  const partners = await partnerOptions();
  const branches = (await listBranches(partners.map((p) => p.id))).filter((b) => b.status === "active");
  return partners.map((p) => ({
    id: p.id,
    name: pick(p.name_en, p.name_ar, locale),
    branches: branches.filter((b) => b.partner_id === p.id).map((b) => ({ id: b.id, name: pick(b.name_en, b.name_ar, locale) })),
  }));
}

async function getPartner(id: string, locale: Locale) {
  const row = await findPartner(id);
  if (!row) throw notFound();
  return (await present([row], locale))[0];
}

export async function addPartner(input: CreatePartnerBody, userId: string, locale: Locale) {
  return getPartner(await insertPartner(input, userId), locale);
}

export async function editPartner(id: string, changes: UpdatePartnerBody, userId: string, locale: Locale) {
  if (!isUuid(id) || !(await findPartner(id))) throw notFound();
  const { isActive, ...fields } = changes;
  await updatePartner(id, { ...fields, status: isActive === undefined ? undefined : isActive ? "active" : "inactive" }, userId);
  return getPartner(id, locale);
}
