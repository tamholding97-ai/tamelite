import { uploadAttachment, whenEnabled } from "@/modules/support/tickets";

export const POST = whenEnabled(uploadAttachment);
export const dynamic = "force-dynamic";
