export interface CardTypeRow {
  id: string;
  key: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
  price: string; // NUMERIC comes back from pg as a string
  is_active: boolean;
  sort_order: number;
  member_count: number;
  request_count: number;
}

export interface CardType {
  id: string;
  key: string;
  name: string;
  description: string;
  nameEn: string;
  nameAr: string;
  descriptionEn: string;
  descriptionAr: string;
  price: number;
  isActive: boolean;
  sortOrder: number;
  memberCount: number;
  requestCount: number;
}
