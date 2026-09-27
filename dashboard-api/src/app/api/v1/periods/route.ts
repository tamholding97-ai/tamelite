import { create, list } from "@/modules/periods/periods.controller";

export const GET = list;
export const POST = create;
export const dynamic = "force-dynamic";
