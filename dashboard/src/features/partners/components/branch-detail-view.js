"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertCircle, AlertTriangle, ExternalLink, Mail, MapPin, MapPinOff, Pencil, Phone, PowerOff, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { OffersList } from "@/features/offers/components/offers-list";
import { useDeactivateBranch, usePartner, useUpdateBranch } from "../hooks/use-partners";
import { WeekHours } from "./branch-contact-fields";
import { BranchDialog } from "./branch-dialog";
import { BranchesMap } from "./branches-map";

/** One branch of a partner: where it is (pin, address, contact) and the offers valid there. */
export function BranchDetailView({ partnerId, branchId }) {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const { data: partner, isPending, isError, error, refetch } = usePartner(partnerId);
  const update = useUpdateBranch();
  const deactivate = useDeactivateBranch();
  const [confirm, confirmDialog] = useConfirm();
  const [editing, setEditing] = useState(false);

  const branch = partner?.branches.find((b) => b.id === branchId);
  const one = useMemo(() => (branch ? [branch] : []), [branch]);
  const crumbs = [
    { label: t("partners.title"), href: "/partners" },
    { label: partner?.name ?? "…", href: `/partners/${partnerId}` },
    { label: branch?.name ?? "…" },
  ];

  if (isPending) {
    return (
      <div className="grid h-64 place-items-center">
        <Spinner label={t("common.loading")} />
      </div>
    );
  }
  if (isError || !partner || !branch) {
    return (
      <>
        <Breadcrumbs items={crumbs} label={t("common.breadcrumb")} />
        <StateMessage
          icon={AlertCircle}
          title={isError && error?.code !== "PARTNER_NOT_FOUND" ? t("partners.loadFailed") : t("partners.branchDetail.notFound")}
          description={isError && error?.code !== "PARTNER_NOT_FOUND" ? errorMessage(error) : undefined}
          action={
            isError && error?.code !== "PARTNER_NOT_FOUND" ? (
              <Button variant="secondary" onClick={() => refetch()}>
                {t("common.retry")}
              </Button>
            ) : (
              <Link href={partner ? `/partners/${partnerId}` : "/partners"} className="text-brand text-sm font-semibold hover:underline">
                {t("partners.branchDetail.back")}
              </Link>
            )
          }
        />
      </>
    );
  }

  const toggle = async () => {
    if (!(await confirm({ title: t(branch.isActive ? "confirm.branchDeactivate.title" : "confirm.branchActivate.title", { name: branch.name }), description: t(branch.isActive ? "confirm.branchDeactivate.description" : "confirm.branchActivate.description"), confirmLabel: t(branch.isActive ? "confirm.deactivate" : "confirm.activate") }))) return;
    const done = {
      onSuccess: () => toast.success(t(branch.isActive ? "partners.branches.deactivated" : "partners.branches.activated", { name: branch.name })),
      onError: (err) => toast.error(errorMessage(err)),
    };
    if (branch.isActive) deactivate.mutate({ partnerId, id: branch.id }, done);
    else update.mutate({ partnerId, id: branch.id, isActive: true }, done);
  };
  const phones = branch.phones.length ? branch.phones : partner.phone ? [partner.phone] : [];
  const email = branch.email ?? partner.email;

  return (
    <>
      <Breadcrumbs items={crumbs} label={t("common.breadcrumb")} />
      {confirmDialog}

      <Panel className="mb-5">
        <div className="grid gap-5 p-5 lg:grid-cols-[1fr_minmax(0,26rem)]">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {(branch.logo ?? partner.logo) ? (
                // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
                <img
                  src={(branch.logo ?? partner.logo).urls.small}
                  alt=""
                  className="border-line size-10 rounded-lg border object-cover"
                />
              ) : (
                <span className="bg-brand-soft/60 text-brand grid size-10 place-items-center rounded-lg">
                  <MapPin className="size-5" aria-hidden />
                </span>
              )}
              <h1 className="text-ink text-xl font-semibold">{branch.name}</h1>
              <Badge tone={branch.isActive ? "success" : "neutral"} dot>
                {branch.isActive ? t("partners.branchDetail.open") : t("partners.detail.closed")}
              </Badge>
              {branch.isActive && !branch.hasOffer && (
                <Badge tone="warning" dot title={t("partners.branches.needsOffer")}>
                  {t("partners.branches.noOffers")}
                </Badge>
              )}
            </div>
            <p className="text-muted mt-1 text-sm">
              <Link href={`/partners/${partnerId}`} className="hover:text-brand hover:underline">
                {partner.name}
              </Link>
              {branch.category && (
                <>
                  {" · "}
                  <Link href={`/categories/${branch.category.id}`} className="hover:text-brand hover:underline">
                    {branch.category.path.join(" › ")}
                  </Link>
                </>
              )}
            </p>
            {branch.address && <p className="text-ink/80 mt-3 text-sm">{branch.address}</p>}
            <div className="text-ink/80 mt-3 flex flex-col gap-1.5 text-sm">
              {phones.map((phone) => (
                <a key={phone} href={`tel:${phone.replace(/\s/g, "")}`} className="hover:text-brand inline-flex items-center gap-1.5" dir="ltr">
                  <Phone className="text-muted size-3.5" aria-hidden />
                  {phone}
                  {!branch.phones.length && <span className="text-muted text-xs">({t("partners.detail.partnerContact")})</span>}
                </a>
              ))}
              {email && (
                <a href={`mailto:${email}`} className="hover:text-brand inline-flex items-center gap-1.5" dir="ltr">
                  <Mail className="text-muted size-3.5" aria-hidden />
                  {email}
                  {!branch.email && <span className="text-muted text-xs">({t("partners.detail.partnerContact")})</span>}
                </a>
              )}
              {branch.hasPin ? (
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${branch.latitude},${branch.longitude}`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-brand inline-flex items-center gap-1.5 hover:underline"
                >
                  <ExternalLink className="size-3.5" aria-hidden />
                  {t("partners.map.check")} ({branch.latitude}, {branch.longitude})
                </a>
              ) : (
                <span className="text-warning inline-flex items-center gap-1.5">
                  <MapPinOff className="size-3.5" aria-hidden />
                  {t("partners.branches.noPin")}
                </span>
              )}
              {branch.outsideQatar && (
                <span className="text-warning inline-flex items-center gap-1.5">
                  <AlertTriangle className="size-3.5" aria-hidden />
                  {t("partners.map.outsideQatar")}
                </span>
              )}
            </div>
            <div className="mt-4 max-w-md">
              <WeekHours hours={branch.openingHours} today={branch.today} openNow={branch.isOpenNow} />
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => setEditing(true)}>
                <Pencil className="size-4" aria-hidden />
                {t("categories.detail.edit")}
              </Button>
              <Button
                variant="secondary"
                onClick={toggle}
                loading={update.isPending || deactivate.isPending}
                className={branch.isActive ? "text-warning hover:bg-warning-soft" : undefined}
              >
                {branch.isActive ? <PowerOff className="size-4" aria-hidden /> : <RotateCcw className="size-4" aria-hidden />}
                {branch.isActive ? t("partners.branchDetail.close") : t("partners.branchDetail.reopen")}
              </Button>
            </div>
          </div>
          {branch.hasPin && <BranchesMap branches={one} label={t("partners.detail.mapLabel")} />}
        </div>
      </Panel>

      <OffersList partner={partner} branchId={branch.id} title={t("partners.branchDetail.offersTitle")} />

      <BranchDialog open={editing} partner={partner} branch={branch} onClose={() => setEditing(false)} />
    </>
  );
}
