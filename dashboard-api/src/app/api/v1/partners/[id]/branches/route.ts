import { create, list } from "@/modules/partners/branches.controller";

export const GET = list;
export const POST = create;
export const dynamic = "force-dynamic";
