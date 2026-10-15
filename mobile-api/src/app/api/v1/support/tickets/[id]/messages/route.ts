import { reply, whenEnabled } from "@/modules/support/tickets";

export const POST = whenEnabled(reply);
export const dynamic = "force-dynamic";
