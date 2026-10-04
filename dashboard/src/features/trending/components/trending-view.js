"use client";

import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ArrowDown, ArrowUp, Eye, EyeOff, Pin, PinOff, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { useOrderPinned, useSetTrendingMode, useTrending } from "../hooks/use-trending";

/**
 * Trending Categories (the app's home screen): ranked by what members did in the last 30 days.
 * Pin categories to keep them at the top (in your order), or hide ones that shouldn't show.
 */
export function TrendingView() {
  const t = useTranslations("trending");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, refetch } = useTrending();
  const setMode = useSetTrendingMode();
  const order = useOrderPinned();
  const busy = setMode.isPending || order.isPending;
  const change = (item, mode, message) =>
    setMode.mutate({ categoryId: item.category.id, mode }, { onSuccess: () => toast.success(t(message, { name: item.category.name })), onError: (err) => toast.error(errorMessage(err)) });
  const pinned = (data?.items ?? []).filter((i) => i.mode === "pinned");
  const movePinned = (item, step) => {
    const ids = pinned.map((p) => p.category.id);
    const i = ids.indexOf(item.category.id);
    if (!ids[i + step]) return;
    [ids[i], ids[i + step]] = [ids[i + step], ids[i]];
    order.mutate(ids, { onError: (err) => toast.error(errorMessage(err)) });
  };

  if (isPending) {
    return (
      <div className="grid h-64 place-items-center">
        <Spinner label={tc("loading")} />
      </div>
    );
  }
  if (isError) {
    return (
      <StateMessage
        icon={AlertCircle}
        title={t("loadFailed")}
        description={errorMessage(error)}
        action={
          <Button variant="secondary" onClick={() => refetch()}>
            {tc("retry")}
          </Button>
        }
      />
    );
  }
  return (
    <>
      <PageHeader title={t("title")} description={t("description", { count: data.shown })} />
      <div className="flex flex-col gap-5">
        <Panel>
          <PanelHeader title={t("ranking.title")} description={t("ranking.description")} />
          {data.items.length === 0 ? (
            <StateMessage icon={TrendingUp} title={t("ranking.empty")} />
          ) : (
            <Table dense className="min-w-[860px]">
              <thead>
                <tr>
                  <Th className="w-16">{t("columns.position")}</Th>
                  <Th>{t("columns.category")}</Th>
                  <Th className="text-end">{t("columns.opens")}</Th>
                  <Th className="text-end">{t("columns.likes")}</Th>
                  <Th className="text-end">{t("columns.redeems")}</Th>
                  <Th className="text-end">{t("columns.score")}</Th>
                  <Th>{t("columns.how")}</Th>
                  <Th className="text-end">{t("columns.actions")}</Th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item) => {
                  const pinIndex = pinned.findIndex((p) => p.category.id === item.category.id);
                  return (
                    <tr key={item.category.id} className={cn(item.shownAt === null && "opacity-60")}>
                      <Td className="tabular-nums">{item.shownAt ?? "—"}</Td>
                      <Td>
                        <p className="text-ink font-medium">{item.category.name}</p>
                        <p className="text-muted text-[13px]">{item.category.path.join(" › ")}</p>
                        {!item.hasOffers && <p className="text-warning text-[13px]">{t("noOffers")}</p>}
                      </Td>
                      <Td className="text-end tabular-nums">{format.number(item.opens)}</Td>
                      <Td className="text-end tabular-nums">{format.number(item.likes)}</Td>
                      <Td className="text-end tabular-nums">{format.number(item.redeems)}</Td>
                      <Td className="text-end font-semibold tabular-nums">{format.number(item.score)}</Td>
                      <Td>
                        <Badge tone={item.mode === "pinned" ? "success" : "neutral"} dot={item.mode === "pinned"}>
                          {t(`mode.${item.mode}`)}
                        </Badge>
                      </Td>
                      <Td className="text-end whitespace-nowrap">
                        {item.mode === "pinned" ? (
                          <>
                            <Button variant="ghost" size="icon" disabled={busy || pinIndex === 0} onClick={() => movePinned(item, -1)} aria-label={t("up", { name: item.category.name })}>
                              <ArrowUp className="size-4" />
                            </Button>
                            <Button variant="ghost" size="icon" disabled={busy || pinIndex === pinned.length - 1} onClick={() => movePinned(item, 1)} aria-label={t("down", { name: item.category.name })}>
                              <ArrowDown className="size-4" />
                            </Button>
                            <Button variant="ghost" size="sm" disabled={busy} onClick={() => change(item, "auto", "unpinnedToast")}>
                              <PinOff className="size-4" aria-hidden />
                              {t("unpin")}
                            </Button>
                          </>
                        ) : (
                          <Button variant="ghost" size="sm" disabled={busy} onClick={() => change(item, "pinned", "pinnedToast")}>
                            <Pin className="size-4" aria-hidden />
                            {t("pin")}
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" className="text-danger hover:bg-danger-soft" disabled={busy} onClick={() => change(item, "hidden", "hiddenToast")}>
                          <EyeOff className="size-4" aria-hidden />
                          {t("hide")}
                        </Button>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Panel>

        <Panel>
          <PanelHeader title={t("hidden.title")} description={t("hidden.description")} />
          {data.hidden.length === 0 ? (
            <p className="text-muted px-5 py-4 text-sm">{t("hidden.empty")}</p>
          ) : (
            <ul className="divide-line divide-y">
              {data.hidden.map((item) => (
                <li key={item.category.id} className="flex items-center gap-3 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-ink font-medium">{item.category.name}</p>
                    <p className="text-muted text-[13px]">{item.category.path.join(" › ")}</p>
                  </div>
                  <Button variant="secondary" size="sm" disabled={busy} onClick={() => change(item, "auto", "shownToast")}>
                    <Eye className="size-4" aria-hidden />
                    {t("show")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </>
  );
}
