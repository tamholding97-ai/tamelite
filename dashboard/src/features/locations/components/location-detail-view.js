"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ArrowLeft, Building2, ExternalLink, MapPinned, Pencil, Store } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link, useRouter } from "@/i18n/navigation";
import { useLocation, useLocationBranches } from "../hooks/use-locations";
import { LocationDialog } from "./location-dialog";

/** Popular Locations -> one location: its details and every branch in it, grouped by partner. */
export function LocationDetailView({ id }) {
  const t = useTranslations();
  const format = useFormatter();
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const location = useLocation(id);
  const branches = useLocationBranches(id);
  const [editing, setEditing] = useState(false);
  const [search, setSearch] = useState("");

  const crumbs = [{ label: t("nav.items.popularLocations"), href: "/popular-locations" }, { label: location.data?.name ?? t("locations.detail.title") }];
  const back = (
    <Button variant="ghost" size="icon" onClick={() => router.push("/popular-locations")} aria-label={t("locations.detail.back")} tooltip={t("locations.detail.back")}>
      <ArrowLeft className="size-5 rtl:rotate-180" />
    </Button>
  );

  if (location.isPending)
    return (
      <div className="grid h-64 place-items-center">
        <Spinner label={t("common.loading")} />
      </div>
    );
  if (location.isError) {
    const missing = location.error?.code === "LOCATION_NOT_FOUND";
    return (
      <>
        <Breadcrumbs items={crumbs} label={t("common.breadcrumb")} />
        <StateMessage
          icon={AlertCircle}
          title={missing ? t("locations.detail.notFound") : t("locations.detail.loadFailed")}
          description={missing ? undefined : errorMessage(location.error)}
          action={
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => router.push("/popular-locations")}>
                {t("locations.detail.back")}
              </Button>
              {!missing && <Button onClick={() => location.refetch()}>{t("common.retry")}</Button>}
            </div>
          }
        />
      </>
    );
  }

  const l = location.data;
  const totals = branches.data?.totals;
  const term = search.trim().toLowerCase();
  // The search keeps a partner when its name matches (all its branches), else only its matching branches
  const partners = (branches.data?.partners ?? [])
    .map((p) =>
      !term || p.name.toLowerCase().includes(term)
        ? p
        : { ...p, branches: p.branches.filter((b) => [b.name, b.address, b.category].some((v) => v?.toLowerCase().includes(term))) },
    )
    .filter((p) => p.branches.length > 0);
  const stat = (label, value, hint) => (
    <div className="border-line bg-surface rounded-xl border px-4 py-3">
      <p className="text-muted text-[12px] font-medium tracking-wide uppercase">{label}</p>
      <p className="text-ink mt-1 text-xl font-bold tabular-nums">{value}</p>
      {hint && <p className="text-muted text-[12px]">{hint}</p>}
    </div>
  );

  return (
    <>
      <Breadcrumbs items={crumbs} label={t("common.breadcrumb")} />
      <div className="mb-5 flex flex-wrap items-start gap-3">
        {back}
        {l.picture?.urls?.medium || l.picture?.urls?.small ? (
          // eslint-disable-next-line @next/next/no-img-element -- uploaded media, already resized
          <img src={l.picture.urls.medium ?? l.picture.urls.small} alt="" className="border-line size-16 rounded-xl border object-cover" />
        ) : (
          <span className="bg-brand-soft/60 text-brand grid size-16 place-items-center rounded-xl">
            <MapPinned className="size-7" aria-hidden />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-ink text-xl font-semibold">{l.nameEn}</h1>
            <Badge tone={l.isActive ? "success" : "neutral"} dot>
              {l.isActive ? t("locations.active") : t("locations.inactive")}
            </Badge>
          </div>
          <p className="text-muted mt-0.5 w-fit text-sm" dir="rtl" lang="ar">
            {l.nameAr}
          </p>
          <p className="text-muted mt-1 text-[13px]">
            {t("locations.detail.updated", { date: format.dateTime(new Date(l.updatedAt), { dateStyle: "medium" }) })}
            {l.updatedBy ? ` · ${l.updatedBy}` : ""}
          </p>
        </div>
        <Button variant="secondary" onClick={() => setEditing(true)}>
          <Pencil className="size-4" aria-hidden />
          {t("locations.detail.edit")}
        </Button>
      </div>

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stat(t("locations.detail.partners"), totals ? format.number(totals.partners) : "—")}
        {stat(
          t("locations.detail.branches"),
          totals ? format.number(totals.branches) : "—",
          totals && totals.activeBranches !== totals.branches ? t("locations.detail.activeOf", { count: totals.activeBranches }) : null,
        )}
        {stat(t("locations.detail.liveOffers"), totals ? format.number(totals.liveOffers) : "—")}
        {stat(t("locations.detail.created"), format.dateTime(new Date(l.createdAt), { dateStyle: "medium" }))}
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-ink text-lg font-semibold">{t("locations.detail.byPartner")}</h2>
        {(branches.data?.totals.branches ?? 0) > 0 && (
          <Input
            type="search"
            className="w-64"
            placeholder={t("locations.detail.search")}
            aria-label={t("locations.detail.search")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
      </div>

      {branches.isPending ? (
        <Panel>
          <div className="grid h-40 place-items-center">
            <Spinner label={t("common.loading")} />
          </div>
        </Panel>
      ) : branches.isError ? (
        <Panel>
          <StateMessage
            icon={AlertCircle}
            title={t("locations.detail.branchesFailed")}
            description={errorMessage(branches.error)}
            action={
              <Button variant="secondary" onClick={() => branches.refetch()}>
                {t("common.retry")}
              </Button>
            }
          />
        </Panel>
      ) : branches.data.totals.branches === 0 ? (
        <Panel>
          <StateMessage icon={Store} title={t("locations.detail.noBranches")} description={t("locations.detail.noBranchesHint")} />
        </Panel>
      ) : partners.length === 0 ? (
        <Panel>
          <StateMessage icon={Store} title={t("locations.detail.noMatch")} />
        </Panel>
      ) : (
        <div className="flex flex-col gap-4">
          {partners.map((p) => (
            <Panel key={p.id} className="overflow-hidden">
              <div className="border-line flex flex-wrap items-center gap-3 border-b px-5 py-3">
                {p.logo?.urls?.small ? (
                  // eslint-disable-next-line @next/next/no-img-element -- uploaded media, already resized
                  <img src={p.logo.urls.small} alt="" className="border-line size-10 rounded-full border object-cover" />
                ) : (
                  <span className="bg-paper text-muted grid size-10 place-items-center rounded-full">
                    <Building2 className="size-5" aria-hidden />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <Link href={`/partners/${p.id}`} className="text-ink font-semibold hover:underline">
                    {p.name}
                  </Link>
                  <p className="text-muted text-[13px]">{t("locations.detail.branchCount", { count: p.branches.length })}</p>
                </div>
                {!p.isActive && <Badge tone="neutral">{t("locations.detail.partnerInactive")}</Badge>}
              </div>
              <Table className="min-w-[760px]">
                <thead>
                  <tr>
                    <Th>{t("locations.detail.columns.branch")}</Th>
                    <Th>{t("locations.detail.columns.address")}</Th>
                    <Th>{t("locations.detail.columns.phone")}</Th>
                    <Th className="text-end">{t("locations.detail.columns.offers")}</Th>
                    <Th>{t("locations.detail.columns.status")}</Th>
                    <Th className="w-px">
                      <span className="sr-only">{t("locations.detail.columns.map")}</span>
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {p.branches.map((b) => (
                    <tr key={b.id} className="hover:bg-paper/50">
                      <Td>
                        <Link href={`/partners/${p.id}/branches/${b.id}`} className="text-ink font-medium hover:underline">
                          {b.name}
                        </Link>
                        {b.category && <p className="text-muted text-[12px]">{b.category}</p>}
                      </Td>
                      <Td className="text-muted max-w-72 text-[13px]">{b.address || "—"}</Td>
                      <Td className="text-[13px] whitespace-nowrap" dir="ltr">
                        {b.phones?.[0] ?? "—"}
                      </Td>
                      <Td className="text-end tabular-nums">{format.number(b.liveOffers)}</Td>
                      <Td>
                        <Badge tone={b.isActive ? "success" : "neutral"} dot>
                          {b.isActive ? t("locations.active") : t("locations.inactive")}
                        </Badge>
                      </Td>
                      <Td>
                        {b.latitude !== null && b.longitude !== null && (
                          <a
                            href={`https://www.google.com/maps/search/?api=1&query=${b.latitude},${b.longitude}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-brand inline-flex items-center gap-1 text-[13px] font-medium whitespace-nowrap hover:underline"
                          >
                            {t("locations.detail.columns.map")}
                            <ExternalLink className="size-3.5" aria-hidden />
                          </a>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Panel>
          ))}
        </div>
      )}

      <LocationDialog open={editing} location={editing ? l : null} onClose={() => setEditing(false)} />
    </>
  );
}
