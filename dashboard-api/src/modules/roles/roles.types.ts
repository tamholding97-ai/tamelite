export interface RoleRow {
  id: string;
  key: string;
  name_en: string;
  name_ar: string;
  description_en: string;
  description_ar: string;
}

export interface Role {
  id: string;
  key: string;
  name: string;
  description: string;
}

export interface RoleWithCounts extends Role {
  userCount: number;
  permissionCount: number;
}
