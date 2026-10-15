import { one, whenEnabled } from "@/modules/support/tickets";

export const GET = whenEnabled(one);
export const dynamic = "force-dynamic";
