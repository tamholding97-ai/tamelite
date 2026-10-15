import { serveFile, whenEnabled } from "@/modules/support/tickets";

export const GET = whenEnabled(serveFile);
export const dynamic = "force-dynamic";
