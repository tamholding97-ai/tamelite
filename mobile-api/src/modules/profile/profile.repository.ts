import { db, queryOne, type Queryable } from "@/lib/db";

const PHONE_KEY = (column: string) => `regexp_replace(${column}, '[^0-9+]', '', 'g')`;

/** Whether another current member already has this mobile number. */
export async function phoneTakenByOther(memberId: string, phone: string) {
  const row = await queryOne<{ taken: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM members
       WHERE id <> $1 AND status <> 'deactivated' AND phone IS NOT NULL AND ${PHONE_KEY("phone")} = ${PHONE_KEY("$2")}
     ) AS taken`,
    [memberId, phone],
  );
  return Boolean(row?.taken);
}

export async function updateProfile(memberId: string, changes: { name?: string; phone?: string }) {
  // A new number isn't verified yet
  await db.query(
    `UPDATE members
     SET name = COALESCE($2, name), phone = COALESCE($3, phone),
         phone_verified_at = CASE WHEN $3::text IS NOT NULL AND ${PHONE_KEY("phone")} IS DISTINCT FROM ${PHONE_KEY("$3")}
                                  THEN NULL ELSE phone_verified_at END
     WHERE id = $1`,
    [
    memberId,
    changes.name ?? null,
    changes.phone ?? null,
    ],
  );
}
import type { ProfileRow } from "./profile.types";

export function findProfileRow(memberId: string, q: Queryable = db) {
  return queryOne<ProfileRow>(
    `SELECT m.id, m.name, m.email, m.phone, m.status, m.source, m.card_number, m.plan,
            ct.name_en AS card_type_name_en, ct.name_ar AS card_type_name_ar,
            m.membership_period, m.membership_start::text AS membership_start,
            m.membership_end::text AS membership_end, (m.membership_end - CURRENT_DATE) AS days_left,
            m.must_change_password, (m.password_hash IS NOT NULL) AS has_password,
            (m.google_sub IS NOT NULL) AS google_linked, (m.email_verified_at IS NOT NULL) AS email_verified,
            (m.phone_verified_at IS NOT NULL) AS phone_verified, m.last_login_at, m.created_at
     FROM members m
     LEFT JOIN card_types ct ON ct.key = m.plan
     WHERE m.id = $1`,
    [memberId],
    q,
  );
}
