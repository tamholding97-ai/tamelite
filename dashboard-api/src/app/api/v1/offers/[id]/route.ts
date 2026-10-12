import { remove, show, update } from "@/modules/offers/offers.controller";

export const GET = show;
export const PATCH = update;
export const DELETE = remove;
export const dynamic = "force-dynamic";
