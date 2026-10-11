"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, Crown, EyeOff, Pencil, Plus, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/cn";
import { useAuth } from "@/features/auth/auth-provider";
import { usePeriods } from "@/features/periods/hooks/use-periods";
import { useSubscriptionPlans, useUpdateBenefit } from "../hooks/use-card-types";
import { Card3D } from "@/features/card-design/components/card-3d";
import { CardFace, DEFAULT_LAYOUT } from "@/features/card-design/components/card-preview";
import { BenefitDialog } from "./benefit-dialog";
import { CardTypeDialog } from "./card-type-dialog";

/**
 * Subscription Plans: every active card type in full — its price for each period (actual price,
 * discount, price to pay), the card, live member counts and the benefits it includes. The period
 * tabs switch the prices shown on the tiles. Super admins edit the plan and its benefits here.
 */
export function SubscriptionPlansView() {
  const t = useTranslations();
  const errorMessage = useErrorMessage();
  const { can } = useAuth();
  const canManage = can("cardTypes.manage");
  const { data: plans, isPending, isError, error, refetch } = useSubscriptionPlans();
  const { data: allPeriods } = usePeriods();
  const [periodKey, setPeriodKey] = useState(null);
  const [selectedKey, setSelectedKey] = useState(null);
  const [editingPlan, setEditingPlan] = useState(null);
  const [benefitDialog, setBenefitDialog] = useState(null); // { benefit: null | object }

  // The periods at least one plan is offered for, in the Periods order
  const offeredKeys = new Set((plans ?? []).flatMap((p) => p.prices.map((x) => x.periodKey)));
  const periods = (allPeriods ?? []).filter((p) => p.isActive && !p.isSystem && offeredKeys.has(p.key));
  const period = periods.find((p) => p.key === periodKey) ?? periods[0] ?? null;
  const bestSaving = (key) =>
    Math.max(0, ...(plans ?? []).flatMap((p) => p.prices.filter((x) => x.periodKey === key).map((x) => x.discountPercent)));
  const selected =
    plans?.find((p) => p.key === selectedKey) ?? plans?.find((p) => p.isPopular) ?? plans?.[0];

  return (
    <>
      <PageHeader title={t("plans.title")} description={t("plans.description")} />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        {periods.length > 0 && (
          <div role="tablist" aria-label={t("plans.periodTabs")} className="border-line bg-surface flex flex-wrap gap-1 rounded-full border p-1">
            {periods.map((p) => {
              const saving = bestSaving(p.key);
              const active = p.key === period?.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setPeriodKey(p.key)}
                  className={cn(
                    "cursor-pointer rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors",
                    active ? "bg-ink text-white" : "text-muted hover:text-ink",
                  )}
                >
                  {p.name}
                  {saving > 0 && (
                    <span className={cn("ms-1.5 text-xs font-bold", active ? "text-emerald-300" : "text-success")}>
                      {t("plans.upTo", { percent: saving })}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
        <span className="border-success/30 bg-success-soft text-success rounded-full border px-2.5 py-0.5 text-xs font-semibold">
          {t("plans.allQar")}
        </span>
      </div>

      {isPending ? (
        <div className="grid h-64 place-items-center">
          <Spinner label={t("common.loading")} />
        </div>
      ) : isError ? (
        <Panel>
          <StateMessage
            icon={AlertCircle}
            title={t("plans.loadFailed")}
            description={errorMessage(error)}
            action={
              <Button variant="secondary" onClick={() => refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        </Panel>
      ) : plans.length === 0 ? (
        <Panel>
          <StateMessage
            icon={Crown}
            title={t("plans.empty")}
            description={t("plans.emptyHint")}
            action={
              canManage && (
                <Link
                  href="/card-types"
                  className="text-brand text-sm font-semibold hover:underline"
                >
                  {t("plans.goToCardTypes")}
                </Link>
              )
            }
          />
        </Panel>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,2fr)]">
          <div className="flex flex-col gap-3" role="listbox" aria-label={t("plans.title")}>
            {plans.map((plan) => (
              <PlanTile
                key={plan.key}
                plan={plan}
                period={period}
                selected={plan.key === selected.key}
                onSelect={() => setSelectedKey(plan.key)}
              />
            ))}
          </div>
          <PlanDetail
            plan={selected}
            period={period}
            onPickPeriod={setPeriodKey}
            canManage={canManage}
            onEdit={() => setEditingPlan(selected)}
            onAddBenefit={() => setBenefitDialog({ benefit: null })}
            onEditBenefit={(benefit) => setBenefitDialog({ benefit })}
          />
        </div>
      )}

      {canManage && (
        <>
          <CardTypeDialog
            open={Boolean(editingPlan)}
            cardType={editingPlan}
            onClose={() => setEditingPlan(null)}
          />
          <BenefitDialog
            open={Boolean(benefitDialog)}
            plan={selected}
            benefit={benefitDialog?.benefit ?? null}
            onClose={() => setBenefitDialog(null)}
          />
        </>
      )}
    </>
  );
}

/** A plan's price for the chosen period: price to pay, the actual price and discount when there's one. */
function PriceLine({ plan, period, size = "lg" }) {
  const t = useTranslations("plans");
  const format = useFormatter();
  if (plan.isFree) {
    return (
      <span className={cn("font-extrabold", size === "lg" ? "text-2xl" : "text-lg")} style={{ color: plan.cardColor }}>
        {t("free")}
      </span>
    );
  }
  const price = period && plan.prices.find((p) => p.periodKey === period.key);
  if (!price) return <span className="text-muted text-[13px]">{t("notOffered", { period: period?.name ?? "" })}</span>;
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
      {price.discountPercent > 0 && <s className="text-muted text-[13px]">{format.number(price.price)}</s>}
      <span className={cn("font-extrabold", size === "lg" ? "text-2xl" : "text-lg")} style={{ color: plan.cardColor }}>
        {format.number(price.finalPrice)}
      </span>
      <span className="text-muted text-[13px]">{t("perPeriod", { period: price.periodName })}</span>
      {price.discountPercent > 0 && (
        <span className="text-success text-xs font-semibold">{t("save", { percent: format.number(price.discountPercent) })}</span>
      )}
    </span>
  );
}

function PlanTile({ plan, period, selected, onSelect }) {
  const t = useTranslations("plans");
  const format = useFormatter();
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      className={cn(
        "bg-surface w-full cursor-pointer rounded-[var(--radius-panel)] border p-4 text-start transition-shadow hover:shadow-md",
        selected ? "border-ink/80 border-2 shadow-md" : "border-line",
      )}
    >
      <div className="flex items-start gap-3">
        <span className="text-2xl leading-none" aria-hidden>
          {plan.icon || "💳"}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="font-bold">{plan.name}</p>
            {plan.isPopular && (
              <span className="bg-brand rounded-full px-2 py-0.5 text-[11px] font-bold text-white">
                {t("popular")}
              </span>
            )}
          </div>
          {plan.tagline && <p className="text-muted truncate text-[13px]">{plan.tagline}</p>}
        </div>
      </div>
      <div className="mt-3 flex items-end justify-between gap-2">
        <p className="min-w-0">
          <PriceLine plan={plan} period={period} />
        </p>
        <p className="text-muted text-[13px]">
          <span className="text-ink font-semibold">{format.number(plan.activeCards)}</span>{" "}
          {t("activeCardsShort")}
        </p>
      </div>
    </button>
  );
}

function PlanDetail({ plan, period, onPickPeriod, canManage, onEdit, onAddBenefit, onEditBenefit }) {
  const t = useTranslations("plans");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const toggle = useUpdateBenefit();
  const benefits = plan.benefits.filter((b) => b.isActive);
  const inactive = plan.benefits.filter((b) => !b.isActive);

  const setActive = (benefit, isActive) =>
    toggle.mutate(
      { id: benefit.id, isActive },
      {
        onSuccess: () =>
          toast.success(
            t(isActive ? "benefit.reactivated" : "benefit.deactivated", { title: benefit.title }),
          ),
        onError: (err) => toast.error(errorMessage(err)),
      },
    );

  return (
    <Panel className="p-5 sm:p-6">
      <div className="grid gap-6 md:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <CardPreview plan={plan} period={period} />
          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="border-success/30 bg-success-soft rounded-xl border px-3 py-2.5">
              <p className="text-success text-lg font-extrabold">
                {format.number(plan.activeCards)}
              </p>
              <p className="text-success text-xs">{t("activeCards")}</p>
            </div>
            <div className="border-warning/30 bg-warning-soft rounded-xl border px-3 py-2.5">
              <p className="text-warning text-lg font-extrabold">
                {format.number(plan.expiredCards)}
              </p>
              <p className="text-warning text-xs">{t("expiredCards")}</p>
            </div>
          </div>
        </div>

        <div className="min-w-0">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-lg font-bold">{t("membershipTitle", { name: plan.name })}</h2>
            {canManage && (
              <Button variant="secondary" size="sm" onClick={onEdit}>
                <Pencil className="size-3.5" aria-hidden />
                {t("editPlan")}
              </Button>
            )}
          </div>
          {plan.tagline && <p className="text-ink/80 mt-1 text-sm font-medium">{plan.tagline}</p>}
          {plan.description ? (
            <p className="text-muted mt-2 text-sm whitespace-pre-line">{plan.description}</p>
          ) : (
            canManage && <p className="text-muted mt-2 text-sm italic">{t("noDescription")}</p>
          )}
          <PlanPrices plan={plan} period={period} onPickPeriod={onPickPeriod} />
        </div>
      </div>

      {/* Benefits: full width under the card and description */}
      <div className="border-line mt-6 border-t pt-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-muted text-xs font-bold tracking-wide uppercase">
            {t("includedBenefits")}
          </p>
          {canManage && (
            <Button variant="ghost" size="sm" onClick={onAddBenefit}>
              <Plus className="size-3.5" aria-hidden />
              {t("benefit.add")}
            </Button>
          )}
        </div>
        {benefits.length === 0 ? (
          <p className="text-muted mt-2 text-sm">{t("noBenefits")}</p>
        ) : (
          <ul className="mt-2 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {benefits.map((benefit) => (
              <BenefitItem
                key={benefit.id}
                benefit={benefit}
                canManage={canManage}
                onEdit={() => onEditBenefit(benefit)}
                onToggle={() => setActive(benefit, false)}
              />
            ))}
          </ul>
        )}

        {canManage && inactive.length > 0 && (
          <details className="mt-4">
            <summary className="text-muted cursor-pointer text-[13px] font-semibold">
              {t("inactiveBenefits", { count: inactive.length })}
            </summary>
            <ul className="mt-2 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {inactive.map((benefit) => (
                <BenefitItem
                  key={benefit.id}
                  benefit={benefit}
                  canManage
                  onEdit={() => onEditBenefit(benefit)}
                  onToggle={() => setActive(benefit, true)}
                  inactive
                />
              ))}
            </ul>
          </details>
        )}
      </div>
    </Panel>
  );
}

/** Every period the plan is offered for: actual price, discount and price to pay. */
function PlanPrices({ plan, period, onPickPeriod }) {
  const t = useTranslations("plans");
  const format = useFormatter();
  if (plan.isFree) return <p className="text-muted mt-4 text-sm">{t("freeNoPeriod")}</p>;
  if (plan.prices.length === 0) return <p className="text-muted mt-4 text-sm">{t("noPrices")}</p>;
  return (
    <div className="mt-4">
      <p className="text-muted text-xs font-bold tracking-wide uppercase">{t("pricesTitle")}</p>
      <ul className="mt-2 grid gap-2 sm:grid-cols-2">
        {plan.prices.map((p) => (
          <li key={p.periodKey}>
            <button
              type="button"
              onClick={() => onPickPeriod(p.periodKey)}
              aria-pressed={p.periodKey === period?.key}
              className={cn(
                "bg-paper/70 flex w-full cursor-pointer flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border px-3.5 py-2.5 text-start",
                p.periodKey === period?.key ? "border-ink/60" : "border-transparent",
              )}
            >
              <span className="text-[13.5px] font-semibold whitespace-nowrap">{p.periodName}</span>
              <span className="text-end text-[13px] whitespace-nowrap">
                {p.discountPercent > 0 && (
                  <>
                    <s className="text-muted me-1.5">{format.number(p.price)}</s>
                    <span className="text-success me-1.5 text-xs font-semibold">−{format.number(p.discountPercent)}%</span>
                  </>
                )}
                <span className="font-bold">{t("qar", { amount: format.number(p.finalPrice) })}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BenefitItem({ benefit, canManage, onEdit, onToggle, inactive = false }) {
  const t = useTranslations("plans.benefit");
  return (
    <li
      className={cn(
        "group bg-paper/70 flex items-start gap-3 rounded-xl px-3.5 py-3",
        inactive && "opacity-60",
      )}
    >
      <span className="text-lg leading-none" aria-hidden>
        {benefit.icon || "✓"}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-semibold">{benefit.title}</p>
        {benefit.detail && <p className="text-muted text-xs">{benefit.detail}</p>}
      </div>
      {canManage && (
        <div className="flex shrink-0 gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={onEdit}
            aria-label={t("editLabel", { title: benefit.title })}
          >
            <Pencil className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={cn("size-7", !inactive && "text-danger hover:bg-danger-soft")}
            onClick={onToggle}
            aria-label={t(inactive ? "reactivateLabel" : "deactivateLabel", {
              title: benefit.title,
            })}
          >
            {inactive ? <RotateCcw className="size-3.5" /> : <EyeOff className="size-3.5" />}
          </Button>
        </div>
      )}
    </li>
  );
}

/** A sample card number in the current format: "90" + member number + check digit, printed 4-4-4. */
const SAMPLE_CARD_NUMBER = "901000000017";

/**
 * The plan's card as members get it, in 3D (drag to spin, Flip to turn over): the artwork uploaded in
 * Card Types, with the holder's name, card number and expiry on the front and the QR on the back,
 * placed as set in Card Design. Without artwork: the plan's colour.
 */
function CardPreview({ plan, period }) {
  const t = useTranslations("plans");
  const months = plan.prices.find((p) => p.periodKey === period?.key)?.months ?? plan.prices[0]?.months ?? null;
  const thru = new Date();
  thru.setMonth(thru.getMonth() + (months ?? 0));
  // Always MM/YY in Latin digits, as printed on the card; no end date = no expiry on the card
  const expiry = plan.isFree || months === null ? null : `${String(thru.getMonth() + 1).padStart(2, "0")}/${String(thru.getFullYear()).slice(2)}`;
  const layout = plan.cardTemplate?.layout ?? DEFAULT_LAYOUT;
  const sample = { name: t("cardHolderSample"), number: SAMPLE_CARD_NUMBER, expiry };
  const fill = `linear-gradient(135deg, ${plan.cardColor} 0%, ${plan.cardColor}cc 45%, #0b1b22 100%)`;
  const url = (image) => image?.urls?.large ?? image?.urls?.medium ?? image?.url ?? null;
  const faceClass = "relative h-full w-full";
  return (
    <Card3D
      label={t("cardPreview", { name: plan.name })}
      flipLabel={t("flipCard")}
      hint={t("cardHint")}
      front={<CardFace side="front" image={url(plan.frontImage)} overlay={url(plan.frontOverlay)} layout={layout} sample={sample} background={fill} className={faceClass} />}
      back={<CardFace side="back" image={url(plan.backImage)} overlay={url(plan.backOverlay)} layout={layout} sample={sample} background={fill} className={faceClass} />}
    />
  );
}
