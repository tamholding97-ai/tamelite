import { mine, create, whenEnabled } from "@/modules/support/tickets";

export const GET = whenEnabled(mine);
export const POST = whenEnabled(create);
export const dynamic = "force-dynamic";
