"use client";

import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { Link } from "@/i18n/navigation";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useAuth } from "@/features/auth/auth-provider";
import { useRoles } from "../hooks/use-roles";

export function RolesView() {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const { data: roles, isPending, isError, error, refetch } = useRoles();

  return (
    <>
      <PageHeader
        title={t("roles.title")}
        description={t("roles.description")}
        actions={
          <Link href="/permissions" className="text-sm font-medium text-brand hover:underline">
            {can("roles.manage") ? t("roles.editPermissions") : t("roles.viewPermissions")}
          </Link>
        }
      />
      <Panel>
        {isPending ? (
          <div className="grid h-48 place-items-center">
            <Spinner label={t("common.loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("roles.loadFailed")}
            description={errorMessage(error)}
            action={<Button variant="secondary" onClick={() => refetch()}>{t("common.retry")}</Button>}
          />
        ) : (
          <Table>
            <thead>
              <tr>
                <Th>{t("roles.columns.role")}</Th>
                <Th className="text-end">{t("roles.columns.users")}</Th>
                <Th className="text-end">{t("roles.columns.permissions")}</Th>
              </tr>
            </thead>
            <tbody>
              {roles.map((role) => (
                <tr key={role.id}>
                  <Td>
                    <p className="font-medium">{role.name}</p>
                    <p className="text-[13px] text-muted">{role.description}</p>
                  </Td>
                  <Td className="text-end tabular-nums">{format.number(role.userCount)}</Td>
                  <Td className="text-end tabular-nums">{format.number(role.permissionCount)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>
    </>
  );
}
