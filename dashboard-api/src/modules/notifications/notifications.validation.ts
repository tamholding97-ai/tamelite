import { z } from "zod";
import { PAGE_SIZE_MAX } from "@/config/constants";
import { queryWithDefault } from "@/utils/validation";

const text = (max: number, label: string) => z.string().trim().min(1, `${label} is required`).max(max, `${label} is too long (max ${max})`);

const audience = {
  audience: z.enum(["all", "card_type", "member"]),
  cardType: z.string().trim().toLowerCase().max(40).optional(),
  memberId: z.string().uuid().optional(),
};

const audienceRules = <T extends { audience: string; cardType?: string; memberId?: string }>(v: T, ctx: z.RefinementCtx) => {
  if (v.audience === "card_type" && !v.cardType) ctx.addIssue({ code: "custom", path: ["cardType"], message: "Choose a card type" });
  if (v.audience === "member" && !v.memberId) ctx.addIssue({ code: "custom", path: ["memberId"], message: "Choose a member" });
};

// An admin's message: title and body in both languages, and who receives it
export const sendBroadcastBody = z
  .object({
    titleEn: text(100, "English title"),
    titleAr: text(100, "Arabic title"),
    bodyEn: text(1000, "English message"),
    bodyAr: text(1000, "Arabic message"),
    ...audience,
  })
  .superRefine(audienceRules);

export const audienceQuery = z.object(audience).superRefine(audienceRules);

export const listBroadcastsQuery = z.object({
  page: queryWithDefault(z.coerce.number().int().min(1), 1),
  pageSize: queryWithDefault(z.coerce.number().int().min(1).max(PAGE_SIZE_MAX), 10),
});

export type SendBroadcastBody = z.infer<typeof sendBroadcastBody>;
export type AudienceQuery = z.infer<typeof audienceQuery>;
export type ListBroadcastsQuery = z.infer<typeof listBroadcastsQuery>;
