import { likePartnerRoute, myPartners } from "@/modules/partners/partners.controller";

export const GET = myPartners;
export const POST = likePartnerRoute;
export const dynamic = "force-dynamic";
