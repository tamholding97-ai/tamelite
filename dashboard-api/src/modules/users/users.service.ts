import { SUPER_ADMIN_ROLE, type Locale } from "@/config/constants";
import { isUniqueViolation, withTransaction } from "@/lib/db";
import { AppError, Errors } from "@/lib/errors";
import { presentRole } from "@/modules/roles/roles.service";
import { findRoleById } from "@/modules/roles/roles.repository";
import { isUuid, toIso } from "@/utils/validation";
import {
  countOtherActiveSuperAdmins,
  findUserById,
  insertInvitedUser,
  listUsers,
  updateUser,
} from "./users.repository";
import type { User, UserRow } from "./users.types";
import type { CreateUserBody, ListUsersQuery, UpdateUserBody } from "./users.validation";

const userNotFound = () => new AppError("USER_NOT_FOUND", "User not found");
const roleNotFound = () => new AppError("ROLE_NOT_FOUND", "Role not found");

export function presentUser(row: UserRow, locale: Locale): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    roleId: row.role_id,
    status: row.status,
    createdAt: toIso(row.created_at),
    lastLoginAt: toIso(row.last_login_at),
    role:
      row.role_id && row.role_key
        ? presentRole(
            {
              id: row.role_id,
              key: row.role_key,
              name_en: row.role_name_en ?? "",
              name_ar: row.role_name_ar ?? "",
              description_en: row.role_description_en ?? "",
              description_ar: row.role_description_ar ?? "",
            },
            locale,
          )
        : null,
  };
}

export async function getUsers(query: ListUsersQuery, locale: Locale) {
  // An unknown role id simply matches nothing
  if (query.roleId && !isUuid(query.roleId)) return { items: [], total: 0, page: query.page, pageSize: query.pageSize };
  const { rows, total } = await listUsers(query);
  return { items: rows.map((row) => presentUser(row, locale)), total, page: query.page, pageSize: query.pageSize };
}

export async function inviteUser(input: CreateUserBody, locale: Locale) {
  if (!isUuid(input.roleId) || !(await findRoleById(input.roleId))) throw roleNotFound();
  try {
    const id = await insertInvitedUser(input);
    return presentUser((await findUserById(id))!, locale);
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError("EMAIL_ALREADY_EXISTS", "Email already exists");
    throw error;
  }
}

export async function changeUser(actorId: string, id: string, changes: UpdateUserBody, locale: Locale) {
  if (!isUuid(id)) throw userNotFound();
  if (id === actorId) throw Errors.notAllowed("You cannot change your own status or role");
  if (changes.roleId && !isUuid(changes.roleId)) throw roleNotFound();

  await withTransaction(async (tx) => {
    const user = await findUserById(id, tx);
    if (!user) throw userNotFound();

    let newRoleKey = user.role_key;
    if (changes.roleId) {
      const role = await findRoleById(changes.roleId, tx);
      if (!role) throw roleNotFound();
      newRoleKey = role.key;
    }
    if (changes.status === "active" && user.status === "invited") {
      throw Errors.notAllowed("Invited admins become active when they accept their invite");
    }

    // Never leave the system without an active super admin
    const losesSuperAdmin =
      user.role_key === SUPER_ADMIN_ROLE &&
      user.status === "active" &&
      (newRoleKey !== SUPER_ADMIN_ROLE || changes.status === "suspended");
    if (losesSuperAdmin && (await countOtherActiveSuperAdmins(id, tx)) === 0) {
      throw Errors.notAllowed("At least one active admin with full access must remain");
    }

    await updateUser(id, changes, tx);
  });

  return presentUser((await findUserById(id))!, locale);
}
