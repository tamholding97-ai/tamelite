"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ChevronLeft, ChevronRight, Plus, Search, UserX } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useAuth } from "@/features/auth/auth-provider";
import { useRoles } from "@/features/roles/hooks/use-roles";
import { useUpdateUser, useUsers } from "../hooks/use-users";
import { InviteUserDialog } from "./invite-user-dialog";
import { StatusBadge } from "./status-badge";

const PAGE_SIZE = 8;

export function UsersView() {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canInvite = can("users.create");
  const canSuspend = can("users.suspend");
  const canViewRoles = can("roles.view");

  const [search, setSearch] = useState("");
  const [roleId, setRoleId] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [inviteOpen, setInviteOpen] = useState(false);
  const debouncedSearch = useDebouncedValue(search);

  const { data: roles = [] } = useRoles({ enabled: canViewRoles });
  const { data, isPending, isError, error, isFetching, refetch } = useUsers({
    page,
    pageSize: PAGE_SIZE,
    search: debouncedSearch,
    roleId,
    status,
  });
  const updateUser = useUpdateUser();

  const resetPage = (setter) => (e) => {
    setter(e.target.value);
    setPage(1);
  };

  const toggleSuspend = (user) => {
    const nextStatus = user.status === "suspended" ? "active" : "suspended";
    updateUser.mutate(
      { id: user.id, status: nextStatus },
      {
        onSuccess: () => toast.success(t(nextStatus === "suspended" ? "users.suspended" : "users.reactivated", { name: user.name })),
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  };

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const hasFilters = Boolean(debouncedSearch || roleId || status);

  return (
    <>
      <PageHeader
        title={t("users.title")}
        description={t("users.description")}
        actions={
          canInvite && (
            <Button onClick={() => setInviteOpen(true)}>
              <Plus className="size-4" aria-hidden />
              {t("users.inviteButton")}
            </Button>
          )
        }
      />

      <Panel>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-4">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <Input
              type="search"
              value={search}
              onChange={resetPage(setSearch)}
              placeholder={t("users.searchPlaceholder")}
              aria-label={t("users.searchPlaceholder")}
              className="ps-9"
            />
          </div>
          {canViewRoles && (
            <Select value={roleId} onChange={resetPage(setRoleId)} aria-label={t("users.fields.role")} className="w-auto min-w-40">
              <option value="">{t("users.allRoles")}</option>
              {roles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </Select>
          )}
          <Select value={status} onChange={resetPage(setStatus)} aria-label={t("users.fields.status")} className="w-auto min-w-36">
            <option value="">{t("users.allStatuses")}</option>
            {["active", "invited", "suspended"].map((s) => (
              <option key={s} value={s}>
                {t(`users.status.${s}`)}
              </option>
            ))}
          </Select>
          {isFetching && !isPending && <Spinner />}
        </div>

        {isPending ? (
          <div className="grid h-64 place-items-center">
            <Spinner label={t("common.loading")} />
          </div>
        ) : isError ? (
          <StateMessage
            icon={AlertCircle}
            title={t("users.loadFailed")}
            description={errorMessage(error)}
            action={<Button variant="secondary" onClick={() => refetch()}>{t("common.retry")}</Button>}
          />
        ) : data.items.length === 0 ? (
          <StateMessage
            icon={UserX}
            title={hasFilters ? t("users.emptyFiltered") : t("users.empty")}
            description={hasFilters ? t("users.emptyFilteredHint") : t("users.emptyHint")}
            action={
              hasFilters ? (
                <Button variant="secondary" onClick={() => { setSearch(""); setRoleId(""); setStatus(""); setPage(1); }}>
                  {t("users.clearFilters")}
                </Button>
              ) : (
                canInvite && <Button onClick={() => setInviteOpen(true)}>{t("users.inviteButton")}</Button>
              )
            }
          />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <Th>{t("users.fields.name")}</Th>
                  <Th>{t("users.fields.role")}</Th>
                  <Th>{t("users.fields.status")}</Th>
                  <Th>{t("users.fields.lastLogin")}</Th>
                  <Th className="w-px">
                    <span className="sr-only">{t("common.actions")}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((user) => (
                  <tr key={user.id} className="hover:bg-paper/50">
                    <Td>
                      <div className="flex items-center gap-3">
                        <Avatar name={user.name} />
                        <div className="min-w-0">
                          <p className="font-medium">{user.name}</p>
                          <p className="truncate text-[13px] text-muted" dir="ltr">
                            {user.email}
                          </p>
                        </div>
                      </div>
                    </Td>
                    <Td>{user.role?.name}</Td>
                    <Td>
                      <StatusBadge status={user.status} />
                    </Td>
                    <Td className="whitespace-nowrap text-muted">
                      {user.lastLoginAt ? format.relativeTime(new Date(user.lastLoginAt), new Date()) : t("users.never")}
                    </Td>
                    <Td className="text-end">
                      {canSuspend && user.status !== "invited" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => toggleSuspend(user)}
                          loading={updateUser.isPending && updateUser.variables?.id === user.id}
                        >
                          {user.status === "suspended" ? t("users.reactivate") : t("users.suspend")}
                        </Button>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>

            <div className="flex items-center justify-between gap-3 px-5 py-3 text-sm text-muted">
              <p>
                {t("common.pagination", {
                  from: format.number((data.page - 1) * data.pageSize + 1),
                  to: format.number(Math.min(data.page * data.pageSize, data.total)),
                  total: format.number(data.total),
                })}
              </p>
              <div className="flex items-center gap-1">
                <Button variant="secondary" size="icon" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label={t("common.previous")}>
                  <ChevronLeft className="size-4 rtl:rotate-180" />
                </Button>
                <Button variant="secondary" size="icon" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)} aria-label={t("common.next")}>
                  <ChevronRight className="size-4 rtl:rotate-180" />
                </Button>
              </div>
            </div>
          </>
        )}
      </Panel>

      {canInvite && <InviteUserDialog open={inviteOpen} onClose={() => setInviteOpen(false)} />}
    </>
  );
}
