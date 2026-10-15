import { categories, whenEnabled } from "@/modules/support/tickets";

export const GET = whenEnabled(categories);
export const dynamic = "force-dynamic";
