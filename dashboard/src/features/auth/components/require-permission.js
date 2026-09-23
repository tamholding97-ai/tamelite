"use client";

import { useTranslations } from "next-intl";
import { Lock } from "lucide-react";
import { Panel } from "@/components/ui/panel";
import { StateMessage } from "@/components/ui/state-message";
import { useAuth } from "../auth-provider";

// Page-level gate. Shows a "no access" state instead of a page that would only fail to load.
export function RequirePermission({ permission, children }) {
  const { can } = useAuth();
  const t = useTranslations("forbidden");

  if (can(permission)) return children;
  return (
    <Panel>
      <StateMessage icon={Lock} title={t("title")} description={t("description")} />
    </Panel>
  );
}
