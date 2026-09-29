import { create, list } from "@/modules/offers/offers.controller";

export const GET = list;
export const POST = create;
export const dynamic = "force-dynamic";
