"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, Layers, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { CardTypeBadge } from "@/features/card-requests/components/card-badges";
import { useCardTypes, useDeleteCardType } from "../hooks/use-card-types";
import { CardTypeDialog } from "./card-type-dialog";

export function CardTypesView() {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { data: cardTypes, isPending, isError, error, refetch } = useCardTypes({ includeInactive: true });
  const remove = useDeleteCardType();

  const [editing, setEditing] = useState(undefined); // undefined = closed, null = new, object = edit
  const [deleting, setDeleting] = useState(null);

  const usage = (type) => type.memberCount + type.requestCount;
  const closeDelete = () => {
    remove.reset();
    setDeleting(null);
  };
  const confirmDelete = () =>
    remove.mutate(deleting.id, {
      onSuccess: () => {
        toast.success(t("cardTypes.deleteDialog.deleted", { name: deleting.name }));
        closeDelete();
      },
      onError: (err) => toast.error(errorMessage(err)),
    });

  return (
    <>
      <PageHeader
        title={t("cardTypes.title")}
        description={t("cardTypes.description")}
        actions={
          <Button onClick={() => setEditing(null)}>
            <Plus className="size-4" aria-hidden />
            {t("cardTypes.addButton")}
          </Button>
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
            title={t("cardTypes.loadFailed")}
            description={errorMessage(error)}
            action={<Button variant="secondary" onClick={() => refetch()}>{t("common.retry")}</Button>}
          />
        ) : cardTypes.length === 0 ? (
          <StateMessage
            icon={Layers}
            title={t("cardTypes.empty")}
            description={t("cardTypes.emptyHint")}
            action={<Button onClick={() => setEditing(null)}>{t("cardTypes.addButton")}</Button>}
          />
        ) : (
          <Table className="min-w-[640px]">
            <thead>
              <tr>
                <Th>{t("cardTypes.columns.name")}</Th>
                <Th>{t("cardTypes.columns.price")}</Th>
                <Th className="text-end">{t("cardTypes.columns.members")}</Th>
                <Th>{t("cardTypes.columns.status")}</Th>
                <Th className="w-px">
                  <span className="sr-only">{t("common.actions")}</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {cardTypes.map((type) => (
                <tr key={type.id} className="hover:bg-paper/50">
                  <Td>
                    <div className="flex flex-col items-start gap-1">
                      <CardTypeBadge type={type.key} name={type.name} />
                      {type.description && <p className="text-[13px] text-muted">{type.description}</p>}
                    </div>
                  </Td>
                  <Td className="whitespace-nowrap">
                    {type.price > 0 ? t("cardTypes.perMonth", { amount: format.number(type.price) }) : t("cardTypes.free")}
                  </Td>
                  <Td className="text-end tabular-nums">{format.number(type.memberCount)}</Td>
                  <Td>
                    <Badge tone={type.isActive ? "success" : "neutral"} dot>
                      {type.isActive ? t("cardTypes.active") : t("cardTypes.inactive")}
                    </Badge>
                  </Td>
                  <Td>
                    <div className="flex justify-end gap-1">
                      <Button variant="ghost" size="icon" onClick={() => setEditing(type)} aria-label={`${t("cardTypes.edit")} ${type.name}`}>
                        <Pencil className="size-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setDeleting(type)}
                        aria-label={`${t("cardTypes.delete")} ${type.name}`}
                        className="text-danger hover:bg-danger-soft"
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Panel>

      <CardTypeDialog open={editing !== undefined} cardType={editing ?? null} onClose={() => setEditing(undefined)} />

      {deleting && (
        <Dialog
          open
          onClose={closeDelete}
          title={t("cardTypes.deleteDialog.title", { name: deleting.name })}
          description={
            usage(deleting) > 0
              ? t("cardTypes.deleteDialog.inUse", { count: usage(deleting) })
              : t("cardTypes.deleteDialog.body")
          }
          closeLabel={t("common.close")}
        >
          <div className="flex justify-end gap-2">
            {usage(deleting) > 0 ? (
              <>
                <Button variant="secondary" onClick={closeDelete}>
                  {t("common.close")}
                </Button>
                <Button
                  onClick={() => {
                    const type = deleting;
                    closeDelete();
                    setEditing(type);
                  }}
                >
                  {t("cardTypes.edit")}
                </Button>
              </>
            ) : (
              <>
                <Button variant="secondary" onClick={closeDelete} disabled={remove.isPending}>
                  {t("common.cancel")}
                </Button>
                <Button variant="danger" onClick={confirmDelete} loading={remove.isPending}>
                  {t("cardTypes.deleteDialog.submit")}
                </Button>
              </>
            )}
          </div>
        </Dialog>
      )}
    </>
  );
}
