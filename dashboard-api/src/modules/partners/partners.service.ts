import type { Locale } from "@/config/constants";
import { AppError } from "@/lib/errors";
import { sameName } from "@/lib/names";
import { picturesFor } from "@/modules/attachments/attachments.service";
import { categoryLookup } from "@/modules/categories/categories.service";
import { isUuid } from "@/utils/validation";
import { listBranches } from "./branches.repository";
import { presentBranch } from "./branches.service";
import { findPartner, insertPartner, moveBranchesInto, listPartners, partnerCounts, partnerOptions, updatePartner, type PartnerRow } from "./partners.repository";
import type { CreatePartnerBody, ListPartnersQuery, UpdatePartnerBody } from "./partners.validation";

// Partners: the shops, restaurants and venues that give the offers, each with its branches (map
// pins). Never deleted: "delete" makes a partner inactive, which hides its offers in the app.

const notFound = () => new AppError("PARTNER_NOT_FOUND", "Partner not found");

type Lookup = Awaited<ReturnType<typeof categoryLookup>>;

/** A category newly given to a partner or branch must exist and be shown in the app. */
export function checkCategory(categories: Lookup, id: string) {
  if (!categories.byId.has(id)) throw new AppError("CATEGORY_NOT_FOUND", "Category not found");
  if (!categories.shown.get(id)) throw new AppError("CATEGORY_INACTIVE", "This category (or one above it) is inactive");
}
const pick = (en: string, ar: string, locale: Locale) => (locale === "ar" ? ar || en : en);

async function present(rows: PartnerRow[], locale: Locale) {
  const ids = rows.map((r) => r.id);
  const [pictures, branchRows, categories] = await Promise.all([picturesFor("partner", ids), listBranches(ids), categoryLookup(locale)]);
  const branchLogos = await picturesFor(
    "branch",
    branchRows.map((b) => b.id),
  );
  return rows.map((row) => ({
    id: row.id,
    name: pick(row.name_en, row.name_ar, locale),
    nameEn: row.name_en,
    nameAr: row.name_ar,
    /** Made by approving a partner application */
    fromApplication: row.from_application,
    /** Why it's inactive: "manual" (an admin), "no_branches" (automatic: active again with an active branch); null when active */
    inactiveReason: row.status === "active" ? null : (row.inactive_reason ?? "manual"),
    /** Its main category ({ id, name, path, isShown }); null for partners from before categories moved here */
    category: categories.present(row.category_id),
    /** Every branch (active and inactive), in order, each with its category */
    branches: branchRows.filter((b) => b.partner_id === row.id).map((b) => presentBranch(b, locale, categories, branchLogos.get(b.id)?.logo ?? null)),
    branchCount: row.branch_count,
    /** Members see it in the app: it's active and a branch has a live offer. Active but false: show "No live offer: not in the app" */
    isShownInApp: row.status === "active" && row.has_live_offer,
    phone: row.phone,
    email: row.email,
    /** The "Description" on its place page in the app */
    description: pick(row.description_en, row.description_ar, locale),
    descriptionEn: row.description_en,
    descriptionAr: row.description_ar,
    isActive: row.status === "active",
    /** Active offers */
    offerCount: row.offer_count,
    logo: pictures.get(row.id)?.logo ?? null,
    cover: pictures.get(row.id)?.cover ?? null,
    /** Its menu (optional): a PDF or a picture ({ mimeType, url, originalName, ... }) */
    menu: pictures.get(row.id)?.menu ?? null,
    createdAt: row.created_at.toISOString(),
  }));
}

export async function getPartners(filters: ListPartnersQuery, locale: Locale) {
  let categoryIds: string[] | null = null;
  if (filters.categoryId) {
    const categories = await categoryLookup(locale);
    categoryIds = categories.byId.has(filters.categoryId) ? categories.subtree(filters.categoryId) : [];
  }
  const [{ rows, total }, counts] = await Promise.all([listPartners(filters, categoryIds), partnerCounts()]);
  return { items: await present(rows, locale), total, page: filters.page, pageSize: filters.pageSize, counts };
}

/** Active partners with their active branches, for an offer's partner and branches. */
export async function getPartnerOptions(locale: Locale) {
  const partners = await partnerOptions();
  const branches = (await listBranches(partners.map((p) => p.id))).filter((b) => b.status === "active");
  return partners.map((p) => ({
    id: p.id,
    name: pick(p.name_en, p.name_ar, locale),
    categoryId: p.category_id,
    branches: branches.filter((b) => b.partner_id === p.id).map((b) => ({ id: b.id, name: pick(b.name_en, b.name_ar, locale) })),
  }));
}

/** GET /partners/:id: one partner with its branches, pictures and counts. */
export async function getPartner(id: string, locale: Locale) {
  const row = isUuid(id) ? await findPartner(id) : null;
  if (!row) throw notFound();
  return (await present([row], locale))[0];
}

const needsBranch = () =>
  new AppError("PARTNER_NEEDS_BRANCH", "This partner has no active branch. A branch becomes active with its first offer, and then the partner does too.");

/** No two partners with the same name (upper / lower case and spaces don't count). */
export async function checkPartnerName(names: { en?: string | null; ar?: string | null }, exceptId: string | null = null) {
  const taken = await sameName("partners", names, { exceptId });
  if (taken) throw new AppError("PARTNER_NAME_TAKEN", `A partner with this ${taken === "en" ? "English" : "Arabic"} name already exists (active or not)`);
}

export async function addPartner(input: CreatePartnerBody, userId: string, locale: Locale) {
  // A new partner has no branches yet, so it starts inactive
  if (input.isActive) throw needsBranch();
  checkCategory(await categoryLookup(locale), input.categoryId);
  await checkPartnerName({ en: input.nameEn, ar: input.nameAr });
  return getPartner(await insertPartner(input, userId), locale);
}

export async function editPartner(id: string, changes: UpdatePartnerBody, userId: string, locale: Locale) {
  const current = isUuid(id) ? await findPartner(id) : null;
  if (!current) throw notFound();
  // Active only with at least one active branch (what members visit)
  if (changes.isActive === true && current.status !== "active" && current.branch_count === 0) throw needsBranch();
  if (changes.nameEn !== undefined || changes.nameAr !== undefined) {
    await checkPartnerName({ en: changes.nameEn ?? current.name_en, ar: changes.nameAr ?? current.name_ar }, id);
  }
  const newCategory = changes.categoryId && changes.categoryId !== current.category_id ? changes.categoryId : null;
  const categories = newCategory ? await categoryLookup(locale) : null;
  if (newCategory) checkCategory(categories!, newCategory);
  const { isActive, ...fields } = changes;
  // Made inactive by an admin: stays so (not switched back on by its branches)
  await updatePartner(
    id,
    { ...fields, status: isActive === undefined ? undefined : isActive ? "active" : "inactive", inactiveReason: isActive === undefined ? undefined : isActive ? null : "manual" },
    userId,
  );
  // Branches follow: those outside the new category move into it (sub-categories inside it stay)
  if (newCategory) await moveBranchesInto(id, newCategory, categories!.subtree(newCategory));
  return getPartner(id, locale);
}
