import { env } from "@/config/env";
import { openApiSpec } from "@/docs/openapi";
import { fail } from "@/lib/response";

const TICKETS_TAG = "Support tickets";

// The spec without the support ticket endpoints while they're switched off (SUPPORT_TICKETS_ENABLED)
function withoutTickets() {
  const paths = Object.fromEntries(
    Object.entries(openApiSpec.paths).filter(([, ops]) => !Object.values(ops as Record<string, { tags?: string[] }>).some((op) => op.tags?.includes(TICKETS_TAG))),
  );
  return { ...openApiSpec, tags: openApiSpec.tags.filter((t) => t.name !== TICKETS_TAG), paths };
}

// GET /api/openapi.json - the OpenAPI 3 spec (for Swagger UI, Postman, code generators)
export function GET() {
  if (!env().API_DOCS) return fail("NOT_FOUND", "Not found");
  return Response.json(env().SUPPORT_TICKETS_ENABLED ? openApiSpec : withoutTickets());
}
export const dynamic = "force-dynamic";
