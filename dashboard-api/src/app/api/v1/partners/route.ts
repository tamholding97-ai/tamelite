import { create, list } from "@/modules/partners/partners.controller";

export const GET = list;
export const POST = create;
export const dynamic = "force-dynamic";
