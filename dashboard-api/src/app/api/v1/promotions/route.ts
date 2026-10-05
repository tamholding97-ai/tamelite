import { create, list } from "@/modules/promotions/promotions.controller";

export const GET = list;
export const POST = create;
export const dynamic = "force-dynamic";
