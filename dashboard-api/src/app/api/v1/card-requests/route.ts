import { create, list } from "@/modules/card-requests/card-requests.controller";

export const GET = list;
export const POST = create;
export const dynamic = "force-dynamic";
