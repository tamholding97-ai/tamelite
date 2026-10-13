"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, Eye, Heart, ImageOff, Pencil, Percent, PowerOff, Receipt, RotateCcw, Users, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { usePartner } from "@/features/partners/hooks/use-partners";
import { useOffer, useUpdateOffer } from "../hooks/use-offers";
import { DeactivateOfferDialog } from "./deactivate-offer-dialog";
import { OfferDialog } from "./offer-dialog";
import { OfferState } from "./offers-view";

function Stat({ icon: Icon, label, value }) {
  return (
    <div className="border-line bg-surface flex items-center gap-3 rounded-xl border px-4 py-3">
      <span className="bg-brand-soft/60 text-brand grid size-9 shrink-0 place-items-center rounded-lg">
        <Icon className="size-4" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="text-ink block text-lg leading-tight font-semibold tabular-nums">{value}</span>
        <span className="text-muted block text-xs">{label}</span>
      </span>
    </div>
  );
}

/**
 * One offer with everything about it: pictures, texts in both languages, prices per card type, dates,
 * where it can be used and how much it has been used; edit and deactivate / activate here.
 * Opened from Offers (`/offers/:id`), or from a partner / one of its branches (`partnerId`,
 * `branchId`): the breadcrumbs then lead back there.
 */
export function OfferDetailView({ offerId, partnerId, branchId }) {
  const t = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { data: offer, isPending, isError, error, refetch } = useOffer(offerId);
  const { data: partner } = usePartner(partnerId);
  const update = useUpdateOffer();
  const [ask, askDialog] = useConfirm();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const branch = branchId ? partner?.branches.find((b) => b.id === branchId) : null;
  const title = offer?.title ?? t("offers.detail.title");
  const crumbs = partnerId
    ? [
        { label: t("partners.title"), href: "/partners" },
        { label: partner?.name ?? offer?.partner.name ?? "…", href: `/partners/${partnerId}` },
        ...(branchId ? [{ label: branch?.name ?? "…", href: `/partners/${partnerId}/branches/${branchId}` }] : []),
        { label: title },
      ]
    : [{ label: t("nav.items.offers"), href: "/offers" }, { label: title }];

  if (isPending)
    return (
      <div className="grid h-64 place-items-center">
        <Spinner label={t("common.loading")} />
      </div>
    );
  if (isError) {
    const missing = error?.code === "OFFER_NOT_FOUND";
    return (
      <>
        <Breadcrumbs items={crumbs} label={t("common.breadcrumb")} />
        <StateMessage
          icon={AlertCircle}
          title={missing ? t("offers.detail.notFound") : t("offers.loadFailed")}
          description={missing ? undefined : errorMessage(error)}
          action={!missing && <Button onClick={() => refetch()}>{t("common.retry")}</Button>}
        />
      </>
    );
  }

  const o = offer;
  const money = (amount) => (amount === null || amount === undefined ? "—" : format.number(amount, { style: "currency", currency: o.currency, maximumFractionDigits: 2 }));
  const day = (v) => format.dateTime(new Date(`${v}T00:00:00`), { dateStyle: "medium" });
  const when = (v) => (v ? format.dateTime(new Date(v), { dateStyle: "medium", timeStyle: "short" }) : "—");
  const activate = async () => {
    if (o.isExpired) {
      toast.info(t("offers.endedChangeDate"));
      return setEditing(true);
    }
    if (!(await ask({ title: t("confirm.offerActivate.title", { name: o.title }), description: t("confirm.offerActivate.description"), confirmLabel: t("confirm.activate") }))) return;
    update.mutate({ id: o.id, isActive: true }, { onSuccess: () => toast.success(t("offers.activated", { name: o.title })), onError: (err) => toast.error(errorMessage(err)) });
  };
  const item = (label, value) => (
    <div className="min-w-0">
      <dt className="text-muted text-[12px] font-medium tracking-wide uppercase">{label}</dt>
      <dd className="text-ink mt-0.5 text-sm break-words">{value === null || value === undefined || value === "" ? "—" : value}</dd>
    </div>
  );
  const terms = (list, dir) =>
    list.length ? (
      <ul dir={dir} className="list-disc space-y-1 ps-5">
        {list.map((point, i) => (
          <li key={i}>{point}</li>
        ))}
      </ul>
    ) : null;
  const pictures = [o.cover, ...o.gallery].filter(Boolean);
  // A card price given as the price to pay has its percent off worked out from the prices
  const percentOff = (p) =>
    p.discountPercent ?? (o.originalPrice && p.offerPrice !== null ? Math.round((1 - p.offerPrice / o.originalPrice) * 1000) / 10 : null);

  return (
    <>
      <Breadcrumbs items={crumbs} label={t("common.breadcrumb")} />

      {/* The offer */}
      <Panel className="mb-5 overflow-hidden">
        <div className="flex flex-wrap items-start gap-4 p-5">
          <span className="bg-paper grid h-24 w-36 shrink-0 place-items-center overflow-hidden rounded-xl">
            {o.cover ? (
              // eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address
              <img src={o.cover.urls.medium ?? o.cover.urls.small} alt="" className="size-full object-cover" />
            ) : (
              <ImageOff className="text-muted size-5" aria-label={t("offers.noPicture")} />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-ink text-xl font-semibold">{o.title}</h1>
              <OfferState offer={o} />
            </div>
            <p className="text-muted mt-1 text-sm">
              <Link href={`/partners/${o.partner.id}`} className="hover:text-brand font-medium hover:underline">
                {o.partner.name}
              </Link>
              {" · "}
              {o.allBranches ? t("offers.fields.allBranches") : t("offers.detail.branchCount", { count: o.branches.length })}
            </p>
            {o.offerPrice !== null && (
              <p className="mt-2 text-sm tabular-nums">
                <span className="text-muted me-1.5 line-through">{money(o.originalPrice)}</span>
                <span className="text-ink font-semibold">{money(o.offerPrice)}</span>
                <span className="text-success ms-2">{t("offers.save", { amount: money(o.savings) })}</span>
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setEditing(true)}>
              <Pencil className="size-4" aria-hidden />
              {t("offers.detail.edit")}
            </Button>
            {o.isActive ? (
              <Button variant="secondary" className="text-warning" onClick={() => setConfirm(true)}>
                <PowerOff className="size-4" aria-hidden />
                {t("offers.detail.deactivate")}
              </Button>
            ) : (
              <Button onClick={activate} loading={update.isPending}>
                <RotateCcw className="size-4" aria-hidden />
                {t("offers.detail.activate")}
              </Button>
            )}
          </div>
        </div>
        <div className="border-line grid gap-3 border-t p-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <Stat icon={Eye} label={t("offers.detail.views")} value={format.number(o.usage.views)} />
          <Stat icon={Receipt} label={t("offers.detail.redemptions")} value={format.number(o.usage.redemptions)} />
          <Stat
            icon={Percent}
            label={t("offers.detail.conversion")}
            value={o.usage.views ? format.number(o.usage.redemptions / o.usage.views, { style: "percent", maximumFractionDigits: 1 }) : "—"}
          />
          <Stat icon={Users} label={t("offers.detail.members")} value={format.number(o.usage.members)} />
          <Stat icon={Wallet} label={t("offers.detail.saved")} value={money(o.usage.savings)} />
          <Stat icon={Heart} label={t("offers.columns.likes")} value={format.number(o.likes)} />
        </div>
      </Panel>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        {/* What it is, in both languages */}
        <Panel className="p-5">
          <h2 className="text-ink mb-3 font-semibold">{t("offers.detail.about")}</h2>
          <dl className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              {item(t("offers.fields.titleEn"), o.titleEn)}
              {item(t("offers.fields.titleAr"), <span dir="rtl">{o.titleAr}</span>)}
            </div>
            {item(t("offers.fields.descriptionEn"), o.descriptionEn && <span className="whitespace-pre-line">{o.descriptionEn}</span>)}
            {item(t("offers.fields.descriptionAr"), o.descriptionAr && <span dir="rtl" className="block whitespace-pre-line">{o.descriptionAr}</span>)}
            {item(t("offers.fields.termsEn"), terms(o.termsEn))}
            {item(t("offers.fields.termsAr"), terms(o.termsAr, "rtl"))}
          </dl>
        </Panel>

        <div className="flex flex-col gap-5">
          {/* When and where */}
          <Panel className="p-5">
            <h2 className="text-ink mb-3 font-semibold">{t("offers.detail.whenWhere")}</h2>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
              {item(t("offers.fields.validFrom"), o.validFrom ? day(o.validFrom) : t("offers.now"))}
              {item(t("offers.fields.validTo"), o.validTo ? day(o.validTo) : t("offers.noEnd"))}
              <div className="col-span-2">
                {item(
                  t("offers.fields.where"),
                  o.allBranches ? (
                    t("offers.fields.allBranches")
                  ) : (
                    <span className="flex flex-wrap gap-1.5">
                      {o.branches.map((b) => (
                        <Link key={b.id} href={`/partners/${o.partner.id}/branches/${b.id}`} className="hover:opacity-80">
                          <Badge tone={b.isActive ? "brand" : "neutral"}>{b.isActive ? b.name : `${b.name} ${t("offers.fields.closedBranch")}`}</Badge>
                        </Link>
                      ))}
                    </span>
                  ),
                )}
              </div>
              <div className="col-span-2">
                {item(
                  t("offers.columns.category"),
                  o.categories.length ? (
                    <span className="flex flex-col gap-0.5">
                      {o.categories.map((c) => (
                        <Link key={c.id} href={`/categories/${c.id}`} className={c.isShown ? "hover:text-brand hover:underline" : "text-muted line-through"}>
                          {c.path.join(" › ")}
                        </Link>
                      ))}
                    </span>
                  ) : null,
                )}
              </div>
              {item(t("offers.detail.lastRedeemed"), when(o.usage.lastRedeemedAt))}
              {item(t("offers.detail.created"), when(o.createdAt))}
            </dl>
          </Panel>

          {/* Prices per card type */}
          <Panel className="overflow-hidden">
            <div className="border-line border-b px-5 py-3">
              <h2 className="text-ink font-semibold">{t("offers.detail.cardPrices")}</h2>
            </div>
            {o.cardPrices.length === 0 ? (
              <p className="text-muted px-5 py-4 text-sm">{t("offers.detail.noCardPrices")}</p>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <Th>{t("offers.cardPrices.cardType")}</Th>
                    <Th className="text-end">{t("offers.cardPrices.percent")}</Th>
                    <Th className="text-end">{t("offers.cardPrices.pays")}</Th>
                    <Th className="text-end">{t("offers.detail.saving")}</Th>
                  </tr>
                </thead>
                <tbody>
                  {o.cardPrices.map((p) => (
                    <tr key={p.cardType.key}>
                      <Td className="font-medium">
                        {p.cardType.name}
                        {!p.cardType.isActive && <span className="text-muted ms-1 text-[13px]">({t("offers.cardPrices.inactive")})</span>}
                      </Td>
                      <Td className="text-end tabular-nums">{percentOff(p) === null ? "—" : `${format.number(percentOff(p), { maximumFractionDigits: 1 })}%`}</Td>
                      <Td className="text-end font-semibold tabular-nums">{money(p.offerPrice)}</Td>
                      <Td className="text-success text-end tabular-nums">{money(p.savings)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Panel>
        </div>
      </div>

      {/* Pictures */}
      {pictures.length > 0 && (
        <Panel className="mt-5 p-5">
          <h2 className="text-ink mb-3 font-semibold">{t("offers.detail.pictures")}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {pictures.map((p) => (
              <a key={p.id} href={p.url ?? p.urls.large ?? p.urls.medium} target="_blank" rel="noreferrer" className="bg-paper block aspect-[4/3] overflow-hidden rounded-xl hover:opacity-90">
                {/* eslint-disable-next-line @next/next/no-img-element -- uploaded pictures come from the API's media address */}
                <img src={p.urls.medium ?? p.urls.small} alt="" className="size-full object-cover" />
              </a>
            ))}
          </div>
        </Panel>
      )}

      {askDialog}
      <OfferDialog open={editing} offer={editing ? o : null} lockPartner={partnerId ? (partner ?? null) : null} onClose={() => setEditing(false)} />
      <DeactivateOfferDialog offer={confirm ? o : null} atBranchIds={branchId ? [branchId] : undefined} onClose={() => setConfirm(false)} />
    </>
  );
}
