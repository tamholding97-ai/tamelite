import { parseBody, route } from "@/middleware/route";
import { ok } from "@/lib/response";
import { getPermissions, saveMatrix } from "./permissions.service";
import { saveMatrixBody } from "./permissions.validation";

// GET /api/v1/permissions  -> { permissions, roles, matrix }
export const get = route(async ({ locale }) => ok(await getPermissions(locale)), { permission: "roles.view" });

// PUT /api/v1/permissions  { matrix: { [roleId]: permissionKey[] } }
export const save = route(
  async ({ req }) => {
    const { matrix } = await parseBody(req, saveMatrixBody);
    return ok(await saveMatrix(matrix));
  },
  { permission: "roles.manage" },
);
