import { detail, remove, update } from "@/modules/locations/locations.controller";

export const GET = detail;
export const PATCH = update;
export const DELETE = remove;
export const dynamic = "force-dynamic";
