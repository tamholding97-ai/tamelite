import { get, remove, review, update } from "@/modules/card-requests/card-requests.controller";

export const GET = get;
export const PATCH = review;
export const PUT = update;
export const DELETE = remove;
export const dynamic = "force-dynamic";
