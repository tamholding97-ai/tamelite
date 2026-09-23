import type { CARD_REQUEST_STATUSES, CARD_TYPES } from "@/config/constants";

export type CardType = (typeof CARD_TYPES)[number];
export type CardRequestStatus = (typeof CARD_REQUEST_STATUSES)[number];

export interface CardRequestRow {
  id: string;
  member_id: string | null;
  name: string;
  email: string;
  phone: string | null;
  card_type: CardType;
  status: CardRequestStatus;
  note: string | null;
  reviewed_by: string | null;
  reviewed_by_name: string | null;
  reviewed_at: Date | null;
  requested_at: Date;
}

export interface CardRequest {
  id: string;
  memberId: string | null;
  name: string;
  email: string;
  phone: string | null;
  cardType: CardType;
  status: CardRequestStatus;
  note: string | null;
  reviewedBy: { id: string; name: string } | null;
  reviewedAt: string | null;
  requestedAt: string | null;
}
