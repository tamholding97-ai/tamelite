"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { KeyRound, Pencil, Plus, PowerOff, RotateCcw, ScanLine } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useCreateStaff, usePartnerStaff, useUpdateStaff } from "../hooks/use-partner-staff";

/** The partner's partner app accounts: staff who scan members' QR codes and redeem offers. */
export function StaffPanel({ partner }) {
  const t = useTranslations("partners.staff");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { data, isPending } = usePartnerStaff(partner.id);
  const update = useUpdateStaff();
  const [editing, setEditing] = useState(undefined); // undefined closed, null new, object edit
  const tq = useTranslations("confirm");
  const [confirm, confirmDialog] = useConfirm();
  const items = data?.items ?? [];
  const toggle = async (s) => {
    const key = s.isActive ? "staffDeactivate" : "staffActivate";
    if (await confirm({ title: tq(`${key}.title`, { name: s.name }), description: tq(`${key}.description`), confirmLabel: tq(s.isActive ? "deactivate" : "activate") })) toggleNow(s);
  };
  const toggleNow = (s) =>
    update.mutate(
      { partnerId: partner.id, id: s.id, isActive: !s.isActive },
      { onSuccess: () => toast.success(t(s.isActive ? "deactivated" : "activated", { name: s.name })), onError: (err) => toast.error(errorMessage(err)) },
    );

  return (
    <Panel className="mt-5">
      {confirmDialog}
      <PanelHeader
        title={t("title")}
        description={t("description")}
        actions={
          <Button onClick={() => setEditing(null)}>
            <Plus className="size-4" aria-hidden />
            {t("add")}
          </Button>
        }
      />
      {isPending ? (
        <div className="grid h-24 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : items.length === 0 ? (
        <StateMessage icon={ScanLine} title={t("empty")} description={t("emptyHint")} />
      ) : (
        <Table dense className="min-w-[760px]">
          <thead>
            <tr>
              <Th>{t("columns.name")}</Th>
              <Th>{t("columns.branch")}</Th>
              <Th className="text-end">{t("columns.scans")}</Th>
              <Th className="text-end">{t("columns.redemptions")}</Th>
              <Th>{t("columns.lastLogin")}</Th>
              <Th>{t("columns.status")}</Th>
              <Th className="w-px">
                <span className="sr-only">{tc("actions")}</span>
              </Th>
            </tr>
          </thead>
          <tbody>
            {items.map((s) => (
              <tr key={s.id}>
                <Td>
                  <p className="text-ink font-medium">{s.name}</p>
                  <p className="text-muted text-[13px]" dir="ltr">
                    {s.email}
                  </p>
                </Td>
                <Td className="text-[13px]">{s.branch?.name ?? <span className="text-muted">{t("anyBranch")}</span>}</Td>
                <Td className="text-end tabular-nums">{format.number(s.scans)}</Td>
                <Td className="text-end tabular-nums">{format.number(s.redemptions)}</Td>
                <Td className="text-muted text-[13px] whitespace-nowrap">
                  {s.lastLoginAt ? format.dateTime(new Date(s.lastLoginAt), { dateStyle: "medium", timeStyle: "short" }) : t("never")}
                </Td>
                <Td>
                  <Badge tone={s.isActive ? "success" : "neutral"} dot>
                    {t(s.isActive ? "active" : "inactive")}
                  </Badge>
                </Td>
                <Td className="whitespace-nowrap">
                  <Button variant="ghost" size="icon" onClick={() => setEditing(s)} aria-label={t("editLabel", { name: s.name })}>
                    <Pencil className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => toggle(s)}
                    disabled={update.isPending}
                    aria-label={t(s.isActive ? "deactivateLabel" : "activateLabel", { name: s.name })}
                    className={s.isActive ? "text-warning hover:bg-warning-soft" : undefined}
                  >
                    {s.isActive ? <PowerOff className="size-4" /> : <RotateCcw className="size-4" />}
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      {editing !== undefined && <StaffDialog partner={partner} staff={editing} onClose={() => setEditing(undefined)} />}
    </Panel>
  );
}

function StaffDialog({ partner, staff, onClose }) {
  const t = useTranslations("partners.staff");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const create = useCreateStaff();
  const update = useUpdateStaff();
  const [v, setV] = useState({ name: staff?.name ?? "", email: staff?.email ?? "", password: "", branchId: staff?.branch?.id ?? "" });
  const [error, setError] = useState(null);
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const branches = (partner.branches ?? []).filter((b) => b.isActive || b.id === staff?.branch?.id);
  const submit = (e) => {
    e.preventDefault();
    setError(null);
    if (v.name.trim().length < 2) return setError(t("nameRequired"));
    if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) return setError(t("emailInvalid"));
    if (!staff && !v.password) return setError(t("passwordRequired"));
    const body = { name: v.name.trim(), email: v.email.trim(), branchId: v.branchId || null, ...(v.password ? { password: v.password } : {}) };
    const done = {
      onSuccess: () => {
        toast.success(t(staff ? "saved" : "added", { name: body.name }));
        onClose();
      },
      onError: (err) => setError(errorMessage(err)),
    };
    if (staff) update.mutate({ partnerId: partner.id, id: staff.id, ...body }, done);
    else create.mutate({ partnerId: partner.id, ...body }, done);
  };
  return (
    <Dialog open onClose={onClose} title={staff ? t("editTitle") : t("addTitle")} description={partner.name} closeLabel={tc("close")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label={t("fields.name")} htmlFor="staff-name">
          <Input id="staff-name" value={v.name} onChange={set("name")} maxLength={100} />
        </Field>
        <Field label={t("fields.email")} htmlFor="staff-email" hint={t("fields.emailHint")}>
          <Input id="staff-email" type="email" dir="ltr" value={v.email} onChange={set("email")} />
        </Field>
        <Field label={staff ? t("fields.newPassword") : t("fields.password")} htmlFor="staff-password" hint={t("fields.passwordHint")}>
          <div className="relative">
            <KeyRound className="text-muted pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2" aria-hidden />
            <Input id="staff-password" type="password" autoComplete="new-password" dir="ltr" className="ps-9" value={v.password} onChange={set("password")} />
          </div>
        </Field>
        <Field label={t("fields.branch")} htmlFor="staff-branch" hint={t("fields.branchHint")}>
          <Select id="staff-branch" value={v.branchId} onChange={set("branchId")}>
            <option value="">{t("anyBranch")}</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </Select>
        </Field>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" loading={create.isPending || update.isPending}>
            {tc("save")}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
