import { remove, update } from "@/modules/categories/categories.controller";

export const PATCH = update;
export const DELETE = remove;
export const dynamic = "force-dynamic";
