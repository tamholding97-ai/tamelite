"use client";

import { useState } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { AlertCircle, CreditCard, Download, Heart, History, IdCard, ListOrdered, Receipt, Smartphone, UserRound } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/ui/pagination";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { StatusTabs } from "@/components/ui/status-tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { useScreenLabel } from "@/hooks/use-screen-label";
import { Link, useRouter } from "@/i18n/navigation";
import { formatCardNumber } from "@/lib/card-number";
import { CardTypeBadge } from "@/features/card-requests/components/card-badges";
import { useMemberProfile, useMemberSection } from "../hooks/use-members";
import { CardDownloadDialog } from "./card-download-dialog";
import { MemberCard3D } from "./member-card-3d";
import { StatusBadge as TicketStatus } from "@/features/feedback/components/feedback-bits";
import { FeedbackTypeBadge } from "@/features/feedback/components/app-feedback-tab";
import { FEATURES } from "@/lib/features";

const STATUS_TONES = { active: "success", waiting: "warning", suspended: "danger", expired: "warning", deactivated: "neutral", deleted: "neutral" };

// The tabs: each shows one or more sections (tables), every one in pages, newest first
const TABS = [
  { key: "redemptions", icon: Receipt, sections: ["redemptions"] },
  { key: "membership", icon: CreditCard, sections: ["memberships", "requests", "cardRequests"] },
  { key: "liked", icon: Heart, sections: ["interests", "likedOffers", "likedBranches", "likedPartners"] },
  { key: "activity", icon: History, sections: [...(FEATURES.supportTickets ? ["support"] : []), "feedback", "activity", "searches", "scans", "notifications"] },
  { key: "devices", icon: Smartphone, sections: ["signIns", "devices", "sessions"] },
  { key: "applications", icon: IdCard, sections: ["applications"] },
  // Everything above in one list, newest first (the other tabs stay as they are)
  { key: "timeline", icon: ListOrdered, sections: ["timeline"] },
];
// The timeline's kinds of event, coloured by what they mean
const TIMELINE_TONES = { signInFailed: "danger", redemption: "success", scan: "brand", searched: "brand", search: "brand", signIn: "neutral" };
// How many rows a tab has (from the profile's counts)
const TAB_COUNT = {
  redemptions: (c) => c.redemptions,
  membership: (c) => c.memberships + c.requests + c.cardRequests,
  liked: (c) => c.interests + c.likedOffers + c.likedBranches + c.likedPartners,
  activity: (c) => (FEATURES.supportTickets ? (c.support ?? 0) : 0) + (c.feedback ?? 0) + c.activity + c.searches + c.scans + c.notifications,
  devices: (c) => c.signIns + c.devices + c.sessions,
  applications: (c) => c.applications,
  timeline: (c) => c.activity + c.searches + c.scans + c.notifications + c.signIns + c.sessions + c.redemptions,
};

/** Members -> one member: everything about them (details, card, membership, redemptions, likes, activity...). */
export function MemberDetailView({ id }) {
  const t = useTranslations();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const router = useRouter();
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, refetch } = useMemberProfile(id);
  const [tab, setTab] = useState("redemptions");
  const [downloading, setDownloading] = useState(false);

  const crumbs = [{ label: t("nav.items.members"), href: "/members" }, { label: data?.member.name ?? t("members.detail.title") }];

  if (isPending)
    return (
      <div className="grid h-64 place-items-center">
        <Spinner label={t("common.loading")} />
      </div>
    );
  if (isError)
    return (
      <>
        <Breadcrumbs items={crumbs} label={t("common.breadcrumb")} />
        <StateMessage
          icon={AlertCircle}
          title={error?.code === "MEMBER_NOT_FOUND" ? t("members.detail.notFound") : t("members.detail.loadFailed")}
          description={error?.code === "MEMBER_NOT_FOUND" ? undefined : errorMessage(error)}
          action={
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => router.push("/members")}>
                {t("members.detail.back")}
              </Button>
              {error?.code !== "MEMBER_NOT_FOUND" && <Button onClick={() => refetch()}>{t("common.retry")}</Button>}
            </div>
          }
        />
      </>
    );

  const { member, card, counts, openRequest, notificationsOff, totalSaved } = data;
  const date = (v) => (v ? format.dateTime(new Date(v.length === 10 ? `${v}T00:00:00` : v), { dateStyle: "medium" }) : "—");
  const qar = (n) => format.number(n, { style: "currency", currency: "QAR", maximumFractionDigits: 2 });
  const item = (label, value) => (
    <div className="min-w-0">
      <dt className="text-muted text-[12px] font-medium tracking-wide uppercase">{label}</dt>
      <dd className="text-ink mt-0.5 text-sm break-words">{value ?? "—"}</dd>
    </div>
  );
  const active = TABS.find((x) => x.key === tab) ?? TABS[0];

  return (
    <>
      <Breadcrumbs items={crumbs} label={t("common.breadcrumb")} />
      <div className="mb-5 flex items-start gap-3">
        <Avatar name={member.name} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-ink text-xl font-semibold">{member.name}</h1>
            <Badge tone={STATUS_TONES[member.status] ?? "neutral"} dot>
              {t(`members.status.${member.status}`)}
            </Badge>
            {member.cardType && <CardTypeBadge type={member.cardType} name={member.cardTypeName} />}
          </div>
          <p className="text-muted mt-0.5 text-sm" dir="ltr">
            {[member.email, member.phone].filter(Boolean).join(" · ") || "—"}
          </p>
        </div>
      </div>

      <div className="mb-5 grid gap-4 lg:grid-cols-3">
        <Panel className="p-5">
          <h2 className="text-ink mb-3 flex items-center gap-2 font-semibold">
            <UserRound className="size-4" aria-hidden />
            {t("members.detail.details")}
          </h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            {item(t("members.detail.joined"), date(member.createdAt))}
            {item(t("members.detail.source"), t(`members.source.${member.source}`))}
            {item(t("members.detail.lastActive"), member.lastActiveAt ? format.relativeTime(new Date(member.lastActiveAt), now) : t("members.detail.never"))}
            {item(t("members.detail.timeOnApp"), format.number(Math.round(member.timeOnAppSeconds / 60)) + " " + t("members.detail.minutes"))}
            {item(t("members.detail.twoFactor"), member.twoFactorEnabled ? t("members.detail.on") : t("members.detail.off"))}
            {item(t("members.detail.notificationsOff"), notificationsOff.length ? notificationsOff.map((n) => n.name).join(", ") : t("members.detail.none"))}
            {member.statusChangedAt && item(t("members.detail.statusChanged"), `${date(member.statusChangedAt)}${member.statusChangedBy ? ` · ${member.statusChangedBy.name}` : ""}`)}
            {member.closeReason && item(t("members.detail.closeReason"), member.closeReason)}
          </dl>
        </Panel>

        <Panel className="p-5">
          <h2 className="text-ink mb-3 flex items-center gap-2 font-semibold">
            <CreditCard className="size-4" aria-hidden />
            {t("members.detail.card")}
          </h2>
          {/* Only a paid card is a physical card: none for members without a card type or on the Free card */}
          {member.cardType && card.isFree === false && (
            <div className="mb-4 flex flex-col gap-3">
              <MemberCard3D memberId={member.id} />
              <Button variant="secondary" size="sm" className="self-center" onClick={() => setDownloading(true)}>
                <Download className="size-4" aria-hidden />
                {t("members.actions.downloadCard")}
              </Button>
            </div>
          )}
          {downloading && <CardDownloadDialog member={member} onClose={() => setDownloading(false)} />}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            {item(t("members.detail.cardNumber"), member.cardNumber ? <span dir="ltr">{formatCardNumber(member.cardNumber)}</span> : null)}
            {item(t("members.detail.cardType"), member.cardTypeName)}
            {item(t("members.detail.period"), member.membershipPeriod ? (t.has(`members.detail.periods.${member.membershipPeriod}`) ? t(`members.detail.periods.${member.membershipPeriod}`) : member.membershipPeriod) : null)}
            {item(t("members.detail.validity"), member.membershipStart ? `${date(member.membershipStart)} – ${member.membershipEnd ? date(member.membershipEnd) : "∞"}` : null)}
            {item(
              t("members.detail.daysLeft"),
              member.daysLeft === null ? "—" : member.daysLeft < 0 ? t("members.detail.ended") : format.number(member.daysLeft),
            )}
            {item(t("members.detail.qr"), card.hasQr ? `${t("members.detail.qrActive")} · ${date(card.qrIssuedAt)}` : t("members.detail.none"))}
            {item(
              t("members.detail.design"),
              card.design ? [card.design.front && t("members.detail.front"), card.design.back && t("members.detail.back_")].filter(Boolean).join(" + ") || t("members.detail.none") : t("members.detail.defaultDesign"),
            )}
            {member.membershipNote && item(t("members.detail.note"), member.membershipNote)}
          </dl>
          {openRequest && (
            <p className="bg-warning-soft text-ink mt-3 rounded-lg px-3 py-2 text-[13px]">
              {t("members.detail.openRequest", { kind: openRequest.kind, card: openRequest.cardType, amount: qar(openRequest.amount) })}
            </p>
          )}
        </Panel>

        <Panel className="p-5">
          <h2 className="text-ink mb-3 flex items-center gap-2 font-semibold">
            <Receipt className="size-4" aria-hidden />
            {t("members.detail.numbers")}
          </h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            {item(t("members.detail.redeemed"), format.number(counts.redemptions))}
            {item(t("members.detail.saved"), qar(totalSaved))}
            {item(t("members.detail.likes"), format.number(counts.likedOffers + counts.likedBranches + counts.likedPartners))}
            {item(t("members.detail.notifications"), `${format.number(counts.notifications)} (${t("members.detail.unread", { count: counts.unreadNotifications })})`)}
            {item(t("members.detail.signIns"), format.number(counts.signIns))}
            {item(t("members.detail.devices"), format.number(counts.devices))}
          </dl>
        </Panel>
      </div>

      <Panel>
        <div className="border-line border-b px-5 py-3">
          <StatusTabs
            label={t("members.detail.tabsLabel")}
            value={tab}
            onChange={setTab}
            options={TABS.map((x) => ({ value: x.key, label: `${t(`members.detail.tabs.${x.key}`)} (${format.number(TAB_COUNT[x.key](counts))})` }))}
          />
        </div>
        <div className="flex flex-col gap-6 p-5">
          {active.sections.map((section) => (
            <SectionTable key={section} memberId={id} section={section} showTitle={active.sections.length > 1} />
          ))}
        </div>
      </Panel>
    </>
  );
}

/** One section of the member: a table, 10 a page. */
function SectionTable({ memberId, section, showTitle }) {
  const t = useTranslations("members.detail");
  const tc = useTranslations();
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const screenLabel = useScreenLabel();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const { data, isPending, isError, error } = useMemberSection(memberId, section, page, pageSize);
  const when = (v) => (v ? format.dateTime(new Date(v.length === 10 ? `${v}T00:00:00` : v), v.length === 10 ? { dateStyle: "medium" } : { dateStyle: "medium", timeStyle: "short" }) : "—");
  const qar = (n) => (n === null || n === undefined ? "—" : format.number(n, { style: "currency", currency: "QAR", maximumFractionDigits: 2 }));
  const yesNo = (v) => (v ? t("yes") : t("no"));
  // A translated label when there is one, else the value itself
  const label = (group, value) => (value && t.has(`${group}.${value}`) ? t(`${group}.${value}`) : (value ?? "—"));
  const removed = (r) => (r.removedAt ? <span className="text-muted text-[12px]"> · {t("removedOn", { date: when(r.removedAt) })}</span> : null);
  const partnerLink = (p) => (p?.id ? <Link href={`/partners/${p.id}`} className="hover:text-brand hover:underline">{p.name}</Link> : (p?.name ?? "—"));

  // What a timeline row was about, in words
  const timelineWhat = (r) => {
    switch (r.kind) {
      case "screen":
        return screenLabel(r.detail);
      case "searched":
        return (
          <>
            <span dir="auto">“{r.name}”</span> <span className="text-muted text-[12px]">{t("timelineResults", { count: Number(r.detail ?? 0) })}</span>
          </>
        );
      case "search":
        return (
          <>
            <span dir="auto">“{r.detail}”</span> → {r.name ?? "—"}
          </>
        );
      case "signIn":
      case "signInFailed":
        return label("signInDetail", r.detail);
      case "redemption":
        return (
          <>
            <span className="font-medium">{r.name}</span> · {label("redemptionStatus", r.detail)}
            {r.amount ? <span className="text-success"> · {t("savedAmount", { amount: qar(r.amount) })}</span> : null}
          </>
        );
      case "scan":
        return <>{r.name ?? "—"} · {label("scanResult", r.detail)}</>;
      case "notification":
        return <>{r.name} · {r.detail === "read" ? t("readShort") : t("unreadShort")}</>;
      case "session":
        return t("durationMinutes", { minutes: Math.max(1, Math.round(Number(r.detail ?? 0) / 60)) });
      default:
        return r.name ?? r.detail ?? "—";
    }
  };

  // Columns per section: [header key, cell]
  const COLUMNS = {
    redemptions: [
      ["offer", (r) => <span className="font-medium">{r.offer.title}</span>],
      ["where", (r) => <>{partnerLink(r.partner)}{r.branchName ? ` · ${r.branchName}` : ""}</>],
      ["status", (r) => <Badge tone={r.status === "redeemed" ? "success" : r.status === "voided" ? "danger" : "neutral"}>{label("redemptionStatus", r.status)}</Badge>],
      ["how", (r) => label("redeemSource", r.source)],
      ["paid", (r) => <>{r.originalPrice !== null && <s className="text-muted me-1">{qar(r.originalPrice)}</s>}{qar(r.offerPrice)}</>],
      ["saved", (r) => qar(r.savings)],
      ["when", (r) => when(r.redeemedAt ?? r.claimedAt)],
      ["againOn", (r) => when(r.availableAgainAt)],
    ],
    memberships: [
      ["cardType", (r) => r.cardType.name],
      ["period", (r) => r.period],
      ["from", (r) => when(r.startDate)],
      ["to", (r) => (r.endDate ? when(r.endDate) : "∞")],
      ["source", (r) => r.source],
      ["note", (r) => <>{r.note ?? "—"}{r.endedEarlyAt && <span className="text-muted text-[12px]"> · {t("endedEarly", { date: when(r.endedEarlyAt) })}</span>}</>],
      ["by", (r) => r.createdBy ?? t("byMember")],
    ],
    requests: [
      ["kind", (r) => r.kind],
      ["cardType", (r) => r.cardType.name],
      ["period", (r) => r.period],
      ["amount", (r) => qar(r.amount)],
      ["status", (r) => r.status],
      ["when", (r) => when(r.createdAt)],
    ],
    cardRequests: [
      ["cardType", (r) => r.cardType.name],
      ["period", (r) => r.period ?? "—"],
      ["status", (r) => r.status],
      ["by", (r) => r.requestedBy ?? "—"],
      ["when", (r) => when(r.requestedAt)],
    ],
    interests: [
      ["interest", (r) => <span className={r.removedAt ? "text-muted" : "font-medium"}>{r.name}</span>],
      ["mainCategory", (r) => r.parentName ?? "—"],
      ["likedOn", (r) => <>{when(r.likedAt)}{removed(r)}</>],
    ],
    likedOffers: [
      ["offer", (r) => <span className={r.isActive ? "font-medium" : "text-muted"}>{r.title}</span>],
      ["partner", (r) => partnerLink(r.partner)],
      ["likedOn", (r) => <>{when(r.likedAt)}{removed(r)}</>],
    ],
    likedBranches: [
      ["branch", (r) => <span className={r.isActive ? "font-medium" : "text-muted"}>{r.name}</span>],
      ["partner", (r) => partnerLink(r.partner)],
      ["likedOn", (r) => <>{when(r.likedAt)}{removed(r)}</>],
    ],
    likedPartners: [
      ["partner", (r) => partnerLink(r)],
      ["likedOn", (r) => <>{when(r.likedAt)}{removed(r)}</>],
    ],
    activity: [
      ["kind", (r) => r.kind],
      ["what", (r) => (r.kind === "screen" ? screenLabel(r.screen ?? r.what) : r.what) ?? "—"],
      ["platform", (r) => r.platform ?? "—"],
      ["when", (r) => when(r.at)],
    ],
    searches: [
      ["searched", (r) => <span dir="auto">{r.query}</span>],
      ["results", (r) => format.number(r.results)],
      ["times", (r) => format.number(r.times)],
      ["when", (r) => <>{when(r.at)}{removed(r)}</>],
    ],
    scans: [
      ["kind", (r) => r.kind],
      ["result", (r) => r.result],
      ["where", (r) => [r.partner, r.branch].filter(Boolean).join(" · ") || "—"],
      ["staff", (r) => r.staff ?? "—"],
      ["when", (r) => when(r.at)],
    ],
    notifications: [
      ["title", (r) => <><span className="font-medium">{r.title}</span><p className="text-muted line-clamp-1 text-[12px]">{r.body}</p></>],
      ["push", (r) => r.pushStatus ?? "—"],
      ["email", (r) => r.emailStatus ?? "—"],
      ["read", (r) => (r.readAt ? when(r.readAt) : t("unreadShort"))],
      ["when", (r) => when(r.at)],
    ],
    signIns: [
      ["method", (r) => r.method],
      ["result", (r) => (r.success ? <Badge tone="success">{t("success")}</Badge> : <Badge tone="danger">{r.failureCode ?? t("failed")}</Badge>)],
      ["device", (r) => [r.platform, r.deviceModel, r.osVersion].filter(Boolean).join(" · ") || "—"],
      ["appVersion", (r) => r.appVersion ?? "—"],
      ["ip", (r) => <span dir="ltr">{r.ip ?? "—"}</span>],
      ["when", (r) => when(r.at)],
    ],
    devices: [
      ["device", (r) => [r.platform, r.osVersion].filter(Boolean).join(" · ")],
      ["appVersion", (r) => r.appVersion ?? "—"],
      ["push", (r) => yesNo(r.isActive && r.canPush)],
      ["status", (r) => (r.isActive ? t("activeDevice") : `${t("inactiveDevice")}${r.inactiveReason ? ` (${r.inactiveReason})` : ""}`)],
      ["lastSeen", (r) => when(r.lastSeenAt)],
    ],
    sessions: [
      ["platform", (r) => r.platform ?? "—"],
      ["appVersion", (r) => r.appVersion ?? "—"],
      ["duration", (r) => t("durationMinutes", { minutes: Math.round((r.durationSeconds ?? 0) / 60) })],
      ["when", (r) => when(r.startedAt)],
    ],
    support: [
      ["ticket", (r) => <Link href={`/feedback/${r.id}`} className="text-brand font-mono hover:underline">{r.ticket}</Link>],
      ["subject", (r) => <span className="font-medium">{r.subject}</span>],
      ["status", (r) => <TicketStatus status={r.status} />],
      ["lastActivity", (r) => when(r.lastMessageAt)],
    ],
    feedback: [
      ["kind", (r) => <FeedbackTypeBadge type={r.type} />],
      ["message", (r) => <span className="block max-w-md whitespace-pre-line">{r.message}</span>],
      ["platform", (r) => [r.platform, r.appVersion && `v${r.appVersion}`].filter(Boolean).join(" · ") || "—"],
      ["reviewed", (r) => (r.reviewed ? t("yes") : t("no"))],
      ["when", (r) => <span className="whitespace-nowrap">{when(r.at)}</span>],
    ],
    timeline: [
      ["when", (r) => <span className="whitespace-nowrap">{when(r.at)}</span>],
      ["event", (r) => <Badge tone={TIMELINE_TONES[r.kind] ?? "neutral"}>{label("timelineKinds", r.kind)}</Badge>],
      ["what", (r) => timelineWhat(r)],
      ["where", (r) => r.place ?? "—"],
      ["platform", (r) => r.platform ?? "—"],
    ],
    applications: [
      ["business", (r) => <span className="font-medium">{r.businessName}</span>],
      ["status", (r) => r.status],
      ["note", (r) => r.reviewNote || "—"],
      ["when", (r) => when(r.at)],
      ["decided", (r) => when(r.decidedAt)],
    ],
  };
  const columns = COLUMNS[section] ?? [];

  return (
    <section>
      {showTitle && <h3 className="text-ink mb-2 text-sm font-semibold">{t(`sections.${section}`)}</h3>}
      {isPending ? (
        <div className="grid h-24 place-items-center">
          <Spinner label={tc("common.loading")} />
        </div>
      ) : isError ? (
        <p role="alert" className="text-danger text-sm">
          {errorMessage(error)}
        </p>
      ) : data.items.length === 0 ? (
        <p className="text-muted bg-paper/60 rounded-lg px-4 py-3 text-sm">{t(`empty.${section}`)}</p>
      ) : (
        <div className="border-line overflow-hidden rounded-xl border">
          <div className="overflow-x-auto">
            <Table dense className="min-w-[640px]">
              <thead>
                <tr>
                  {columns.map(([key]) => (
                    <Th key={key}>{t(`columns.${key}`)}</Th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.items.map((row) => (
                  <tr key={row.id ?? JSON.stringify(row)} className="hover:bg-paper/50">
                    {columns.map(([key, cell]) => (
                      <Td key={key} className="text-[13px]">
                        {cell(row)}
                      </Td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
          <Pagination
            className="border-line border-t px-4 py-2"
            page={page}
            pageSize={pageSize}
            total={data.total}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        </div>
      )}
    </section>
  );
}
