"use client";

import { useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, AlertTriangle, Building2, ExternalLink, FileText, Heart, Mail, MapPin, MapPinOff, Pencil, Percent, Phone, Plus, PowerOff, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/cn";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link, useRouter } from "@/i18n/navigation";
import { useOffers } from "@/features/offers/hooks/use-offers";
import { OffersList } from "@/features/offers/components/offers-list";
import { useDeactivateBranch, useDeactivatePartner, usePartner, useUpdateBranch, useUpdatePartner } from "../hooks/use-partners";
import { BranchDialog } from "./branch-dialog";
import { BranchesMap } from "./branches-map";
import { PartnerDialog } from "./partner-dialog";
import { PartnerLogo } from "./partners-view";
import { PartnerPerformance } from "./partner-performance";
import { StaffPanel } from "./staff-panel";
import { useAuth } from "@/features/auth/auth-provider";

function Stat({ icon: Icon, label, value, href }) {
  const body = (
    <>
      <span className="bg-brand-soft/60 text-brand grid size-9 shrink-0 place-items-center rounded-lg">
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="text-ink block text-lg leading-tight font-semibold tabular-nums">{value}</span>
        <span className="text-muted block text-xs">{label}</span>
      </span>
    </>
  );
  const box = "border-line bg-surface flex items-center gap-3 rounded-xl border px-4 py-3";
  return href ? (
    <Link href={href} className={`${box} hover:border-brand/40 hover:bg-brand-soft/15 transition-colors`}>
      {body}
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}

/**
 * One partner: details (logo, cover, category, contact), its branches on a map and in a list (add,
 * edit, close / open), and its offers. Never deleted: inactive hides its offers in the app.
 */
export function PartnerDetailView({ id }) {
  const { can } = useAuth();
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { data: partner, isPending, isError, error, refetch } = usePartner(id);
  // Same query as the offers list below (shared), for the "in members' My List" total
  const { data: offers } = useOffers(useMemo(() => ({ status: "active", partnerId: id, page: 1, pageSize: 100, sortBy: "title", sortDir: "asc" }), [id]));
  const updatePartner = useUpdatePartner();
  const deactivatePartner = useDeactivatePartner();
  const updateBranch = useUpdateBranch();
  const deactivateBranch = useDeactivateBranch();
  const [ask, askDialog] = useConfirm();
  const [editing, setEditing] = useState(false);
  const [branchDialog, setBranchDialog] = useState(undefined); // undefined = closed, null = new, object = edit
  const [confirm, setConfirm] = useState(false);
  const router = useRouter();

  const crumbs = [{ label: t("partners.title"), href: "/partners" }, { label: partner?.name ?? "…" }];
  if (isPending) {
    return (
      <div className="grid h-64 place-items-center">
        <Spinner label={t("common.loading")} />
      </div>
    );
  }
  if (isError || !partner) {
    return (
      <>
        <Breadcrumbs items={crumbs} label={t("common.breadcrumb")} />
        <StateMessage
          icon={AlertCircle}
          title={error?.code === "PARTNER_NOT_FOUND" ? t("partners.detail.notFound") : t("partners.loadFailed")}
          description={error?.code === "PARTNER_NOT_FOUND" ? undefined : errorMessage(error)}
          action={
            error?.code === "PARTNER_NOT_FOUND" ? (
              <Link href="/partners" className="text-brand text-sm font-semibold hover:underline">
                {t("partners.detail.back")}
              </Link>
            ) : (
              <Button variant="secondary" onClick={() => refetch()}>
                {t("common.retry")}
              </Button>
            )
          }
        />
      </>
    );
  }

  const activeBranches = partner.branches.filter((b) => b.isActive);
  const noPin = activeBranches.filter((b) => !b.hasPin).length;
  const likes = (offers?.items ?? []).reduce((n, o) => n + o.likes, 0);
  const toggleBranch = async (branch) => {
    if (!(await ask({ title: t(branch.isActive ? "confirm.branchDeactivate.title" : "confirm.branchActivate.title", { name: branch.name }), description: t(branch.isActive ? "confirm.branchDeactivate.description" : "confirm.branchActivate.description"), confirmLabel: t(branch.isActive ? "confirm.deactivate" : "confirm.activate") }))) return;
    const done = {
      onSuccess: () => toast.success(t(branch.isActive ? "partners.branches.deactivated" : "partners.branches.activated", { name: branch.name })),
      onError: (err) => toast.error(errorMessage(err)),
    };
    if (branch.isActive) deactivateBranch.mutate({ partnerId: partner.id, id: branch.id }, done);
    else updateBranch.mutate({ partnerId: partner.id, id: branch.id, isActive: true }, done);
  };
  const activatePartner = async () => {
    if (await ask({ title: t("confirm.partnerActivate.title", { name: partner.name }), description: t("confirm.partnerActivate.description"), confirmLabel: t("confirm.activate") })) activatePartnerNow();
  };
  const activatePartnerNow = () =>
    updatePartner.mutate(
      { id: partner.id, isActive: true },
      { onSuccess: () => toast.success(t("partners.activated", { name: partner.name })), onError: (err) => toast.error(errorMessage(err)) },
    );
  const runDeactivate = () =>
    deactivatePartner.mutate(partner.id, {
      onSuccess: () => {
        toast.success(t("partners.deactivateDialog.done", { name: partner.name }));
        setConfirm(false);
      },
      onError: (err) => toast.error(errorMessage(err)),
    });

  return (
    <>
      <Breadcrumbs items={crumbs} label={t("common.breadcrumb")} />
      {askDialog}

      {!partner.isActive && <SetupNotice partner={partner} onActivate={activatePartner} activating={updatePartner.isPending} />}

      {/* The partner */}
      <Panel className="mb-5 overflow-hidden">
        {partner.cover && (
          <div className="relative h-36 w-full sm:h-44">
            {/* eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address */}
            <img src={partner.cover.urls.large ?? partner.cover.urls.medium} alt="" className="absolute inset-0 size-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
          </div>
        )}
        <div className="flex flex-wrap items-start gap-4 p-5">
          <PartnerLogo partner={partner} className="size-16 rounded-xl text-xl" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-ink text-xl font-semibold">{partner.name}</h1>
              <Badge tone={partner.isActive ? "success" : "neutral"} dot>
                {partner.isActive ? t("partners.active") : t("partners.inactive")}
              </Badge>
              {partner.fromApplication && <Badge tone="brand" className="whitespace-nowrap">{t("partners.fromApplication")}</Badge>}
              {partner.isActive && !partner.isShownInApp && (
                <Badge tone="warning" dot className="whitespace-nowrap" title={t("partners.notInAppHint")}>
                  {t("partners.notInApp")}
                </Badge>
              )}
              {partner.category ? (
                <Link href={`/categories/${partner.category.id}`} className="hover:opacity-80">
                  <Badge tone="brand">{partner.category.name}</Badge>
                </Link>
              ) : (
                <Badge tone="warning">{t("partners.setCategory")}</Badge>
              )}
            </div>
            <p className="text-muted mt-0.5 text-sm" dir="rtl" lang="ar">
              {partner.nameAr}
            </p>
            <div className="text-ink/80 mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm">
              {partner.phone && (
                <a href={`tel:${partner.phone.replace(/\s/g, "")}`} className="hover:text-brand inline-flex items-center gap-1.5" dir="ltr">
                  <Phone className="text-muted size-3.5" aria-hidden />
                  {partner.phone}
                </a>
              )}
              {partner.email && (
                <a href={`mailto:${partner.email}`} className="hover:text-brand inline-flex items-center gap-1.5" dir="ltr">
                  <Mail className="text-muted size-3.5" aria-hidden />
                  {partner.email}
                </a>
              )}
              {partner.menu && (
                <a href={partner.menu.url} target="_blank" rel="noreferrer" className="text-brand inline-flex items-center gap-1.5 hover:underline">
                  <FileText className="size-3.5" aria-hidden />
                  {t("partners.detail.menu")}
                </a>
              )}
            </div>
            {partner.description && <p className="text-ink/80 mt-3 max-w-2xl text-sm whitespace-pre-line">{partner.description}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setEditing(true)}>
              <Pencil className="size-4" aria-hidden />
              {t("categories.detail.edit")}
            </Button>
            {partner.isActive ? (
              <Button variant="secondary" className="text-warning hover:bg-warning-soft" onClick={() => setConfirm(true)}>
                <PowerOff className="size-4" aria-hidden />
                {t("categories.detail.deactivate")}
              </Button>
            ) : (
              <Button
                variant="secondary"
                onClick={activatePartner}
                loading={updatePartner.isPending}
                disabled={partner.branchCount === 0}
                tooltip={partner.branchCount === 0 ? t("partners.setup.needsBranch") : undefined}
              >
                <RotateCcw className="size-4" aria-hidden />
                {t("categories.detail.activate")}
              </Button>
            )}
          </div>
        </div>
        <div className="border-line grid gap-3 border-t p-5 sm:grid-cols-3">
          <Stat icon={Building2} label={t("partners.detail.branches")} value={format.number(activeBranches.length)} />
          <Stat icon={Percent} label={t("partners.detail.offers")} value={format.number(partner.offerCount)} href={`/offers?partner=${partner.id}`} />
          <Stat icon={Heart} label={t("partners.detail.likes")} value={format.number(likes)} />
        </div>
      </Panel>

      {/* Branches: map + list */}
      <Panel className="mb-5">
        <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
          <div>
            <h2 className="text-ink font-semibold">{t("partners.detail.branchesTitle")}</h2>
            <p className="text-muted text-[13px]">
              {partner.category ? t("partners.detail.branchesHint", { category: partner.category.name }) : t("partners.setCategory")}
            </p>
          </div>
          <Button onClick={() => setBranchDialog(null)} disabled={!partner.category}>
            <Plus className="size-4" aria-hidden />
            {t("partners.branches.add")}
          </Button>
        </div>
        {partner.branches.length === 0 ? (
          <StateMessage icon={MapPin} title={t("partners.detail.noBranches")} description={t("partners.branches.empty")} />
        ) : (
          <>
            <div className="p-5 pb-0">
              <BranchesMap branches={partner.branches} label={t("partners.detail.mapLabel")} />
              {noPin > 0 && (
                <p className="text-warning mt-2 inline-flex items-center gap-1.5 text-[13px]">
                  <MapPinOff className="size-3.5" aria-hidden />
                  {t("partners.branches.withoutPin", { count: noPin })}
                </p>
              )}
            </div>
            <Table className="mt-4 min-w-[860px]">
              <thead>
                <tr>
                  <Th>{t("partners.detail.branch")}</Th>
                  <Th>{t("partners.columns.category")}</Th>
                  <Th>{t("partners.columns.contact")}</Th>
                  <Th>{t("partners.detail.pin")}</Th>
                  <Th className="w-px">
                    <span className="sr-only">{t("common.actions")}</span>
                  </Th>
                </tr>
              </thead>
              <tbody>
                {partner.branches.map((b) => (
                  <tr
                    key={b.id}
                    onClick={(e) => !e.target.closest("button, a") && router.push(`/partners/${partner.id}/branches/${b.id}`)}
                    className={`hover:bg-brand-soft/25 cursor-pointer transition-colors ${b.isActive ? "" : "opacity-70"}`}
                  >
                    <Td>
                      <p className="flex items-center gap-2 font-medium">
                        <Link href={`/partners/${partner.id}/branches/${b.id}`} className="hover:text-brand hover:underline">
                          {b.name}
                        </Link>
                        {!b.isActive && (
                          <Badge tone="neutral" dot>
                            {t("partners.detail.closed")}
                          </Badge>
                        )}
                        {b.isActive && !b.hasOffer && (
                          <Badge tone="warning" dot title={t("partners.branches.needsOffer")}>
                            {t("partners.branches.noOffers")}
                          </Badge>
                        )}
                      </p>
                      {b.address && <p className="text-muted text-[13px]">{b.address}</p>}
                    </Td>
                    <Td className="text-[13px]">{b.category ? b.category.path.join(" › ") : "—"}</Td>
                    <Td className="text-[13px]" dir="ltr">
                      {b.phones.length || b.email ? (
                        <>
                          {b.phones.map((ph) => (
                            <p key={ph}>{ph}</p>
                          ))}
                          {b.email && <p className="text-muted">{b.email}</p>}
                        </>
                      ) : (
                        <span className="text-muted">{t("partners.detail.partnerContact")}</span>
                      )}
                    </Td>
                    <Td className="text-[13px]">
                      {b.hasPin ? (
                        <a
                          href={`https://www.google.com/maps/search/?api=1&query=${b.latitude},${b.longitude}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-brand inline-flex items-center gap-1 hover:underline"
                          dir="ltr"
                        >
                          {b.latitude}, {b.longitude}
                          <ExternalLink className="size-3" aria-hidden />
                        </a>
                      ) : (
                        <span className="text-warning">{t("partners.branches.noPin")}</span>
                      )}
                      {b.outsideQatar && (
                        <span className="text-warning mt-0.5 flex items-center gap-1">
                          <AlertTriangle className="size-3.5" aria-hidden />
                          {t("partners.map.outsideQatar")}
                        </span>
                      )}
                    </Td>
                    <Td>
                      <div className="flex justify-end gap-0.5">
                        <Button variant="ghost" size="icon" onClick={() => setBranchDialog(b)} aria-label={t("partners.branches.editLabel", { name: b.name })}>
                          <Pencil className="size-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => toggleBranch(b)}
                          loading={(updateBranch.isPending || deactivateBranch.isPending) && (updateBranch.variables?.id ?? deactivateBranch.variables?.id) === b.id}
                          aria-label={t(b.isActive ? "partners.branches.deactivateLabel" : "partners.branches.activateLabel", { name: b.name })}
                          className={b.isActive ? "text-warning hover:bg-warning-soft" : undefined}
                        >
                          {b.isActive ? <PowerOff className="size-4" /> : <RotateCcw className="size-4" />}
                        </Button>
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </>
        )}
      </Panel>

      <OffersList partner={partner} title={t("partners.detail.offersTitle")} />

      <PartnerDialog open={editing} partner={partner} onClose={() => setEditing(false)} />
      <BranchDialog open={branchDialog !== undefined} partner={partner} branch={branchDialog ?? null} onClose={() => setBranchDialog(undefined)} />
      {confirm && (
        <Dialog
          open
          onClose={() => setConfirm(false)}
          title={t("partners.deactivateDialog.title", { name: partner.name })}
          description={t("partners.deactivateDialog.body", { count: partner.offerCount })}
          closeLabel={t("common.close")}
        >
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirm(false)}>
              {t("common.cancel")}
            </Button>
            <Button variant="danger" loading={deactivatePartner.isPending} onClick={runDeactivate}>
              {t("partners.deactivateDialog.confirm")}
            </Button>
          </div>
        </Dialog>
      )}

      {can("partnerUsers.manage") && <StaffPanel partner={partner} />}

      <PartnerPerformance partnerId={partner.id} />
    </>
  );
}

/** An inactive partner isn't in the app: what to finish before making it active (a branch is required). */
function SetupNotice({ partner, onActivate, activating }) {
  const t = useTranslations();
  const steps = [
    { key: "pictures", done: Boolean(partner.logo && partner.cover), level: "recommended" },
    { key: "branch", done: partner.branches.length > 0, level: "required" },
    { key: "offers", done: partner.branches.some((b) => b.isActive && b.hasOffer), level: "required" },
    { key: "menu", done: Boolean(partner.menu), level: "optional" },
  ];
  const ready = partner.branchCount > 0;
  return (
    <div role="status" className="border-warning/40 bg-warning-soft/60 mb-5 rounded-xl border px-5 py-4">
      <p className="text-ink font-semibold">{t("partners.setup.title")}</p>
      <p className="text-ink/80 mt-0.5 text-sm">{t("partners.setup.text")}</p>
      <ul className="mt-3 flex flex-col gap-1.5 text-sm">
        {steps.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span
              className={cn("grid size-5 place-items-center rounded-full text-[11px] font-bold text-white", s.done ? "bg-success" : s.level === "required" ? "bg-warning" : "bg-ink/25")}
              aria-hidden
            >
              {s.done ? "✓" : "!"}
            </span>
            <span className={s.done ? "text-muted line-through" : "text-ink"}>{t(`partners.setup.steps.${s.key}`)}</span>
            <span className="text-muted text-[12px]">{t(`partners.setup.${s.level}`)}</span>
          </li>
        ))}
      </ul>
      {/* Made inactive by an admin: switched back on here. Otherwise it goes active by itself */}
      {partner.inactiveReason === "manual" && (
        <div className="mt-3">
          <Button onClick={onActivate} loading={activating} disabled={!ready} tooltip={ready ? undefined : t("partners.setup.needsBranch")}>
            {t("partners.setup.activate")}
          </Button>
        </div>
      )}
    </div>
  );
}
