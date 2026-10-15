"use client";

import { useState } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { AlertCircle, Lock, Send, Smartphone, StickyNote } from "lucide-react";
import { toast } from "sonner";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { controlClass, Select } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { useErrorMessage } from "@/hooks/use-error-message";
import { Link } from "@/i18n/navigation";
import { formatCardNumber } from "@/lib/card-number";
import { cn } from "@/lib/cn";
import { useTicketAssignees, useTicket, useNoteTicket, useReplyTicket, useUpdateTicket } from "../hooks/use-feedback";
import { CATEGORIES, PRIORITIES, PriorityBadge, STATUSES, StatusBadge } from "./feedback-bits";

/**
 * One ticket: the conversation (the member's messages, the team's replies with their delivery, internal
 * notes only admins see), the reply / note box, and on the side its status, priority, category and who
 * has it, the member, the phone it came from, their other tickets and what changed when.
 */
export function TicketView({ id }) {
  const t = useTranslations("feedback");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const { data: ticket, isPending, isError, error, refetch } = useTicket(id);
  const crumbs = [{ label: t("title"), href: "/feedback?tab=support" }, { label: ticket?.ticket ?? "…" }];

  if (isPending)
    return (
      <div className="grid h-64 place-items-center">
        <Spinner label={tc("loading")} />
      </div>
    );
  if (isError)
    return (
      <>
        <Breadcrumbs items={crumbs} label={tc("breadcrumb")} />
        <StateMessage
          icon={AlertCircle}
          title={error?.code === "FEEDBACK_NOT_FOUND" ? t("notFound") : t("loadFailed")}
          description={error?.code === "FEEDBACK_NOT_FOUND" ? undefined : errorMessage(error)}
          action={error?.code !== "FEEDBACK_NOT_FOUND" && <Button onClick={() => refetch()}>{tc("retry")}</Button>}
        />
      </>
    );

  return (
    <>
      <Breadcrumbs items={crumbs} label={tc("breadcrumb")} />
      <div className="mb-5 flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-muted font-mono text-[13px]">{ticket.ticket}</p>
          <h1 className="text-ink text-xl font-semibold">{ticket.subject}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={ticket.status} />
            <PriorityBadge priority={ticket.priority} />
            <span className="text-muted text-[13px]">{t(`category.${ticket.category}`)}</span>
            {ticket.needsReply && <span className="bg-danger-soft text-danger rounded-full px-2 py-0.5 text-xs font-semibold">{t("needsReply")}</span>}
          </div>
        </div>
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex flex-col gap-5">
          <Conversation ticket={ticket} />
          <Composer ticket={ticket} />
        </div>
        <div className="flex flex-col gap-5">
          {/* Saved elsewhere (e.g. a reply changed the status): the form starts again from the ticket */}
          <TicketSettings key={[ticket.status, ticket.priority, ticket.category, ticket.assignedTo?.id].join()} ticket={ticket} />
          <MemberPanel ticket={ticket} />
          <ActivityPanel ticket={ticket} />
        </div>
      </div>
    </>
  );
}

function Conversation({ ticket }) {
  const t = useTranslations("feedback");
  const format = useFormatter();
  const when = (v) => format.dateTime(new Date(v), { dateStyle: "medium", timeStyle: "short" });
  const delivery = (d) => {
    const parts = [];
    if (d.readAt) parts.push(t("delivery.read", { when: when(d.readAt) }));
    if (d.push) parts.push(t("delivery.push", { status: t.has(`delivery.states.${d.push}`) ? t(`delivery.states.${d.push}`) : d.push }));
    if (d.email) parts.push(t("delivery.email", { status: t.has(`delivery.states.${d.email}`) ? t(`delivery.states.${d.email}`) : d.email }));
    return parts.join(" · ");
  };
  return (
    <Panel className="p-5">
      <h2 className="text-ink mb-4 text-[15px] font-semibold">{t("conversation")}</h2>
      <ol className="flex flex-col gap-4">
        {ticket.messages.map((m) => {
          const fromMember = m.sender === "member";
          return (
            <li key={m.id} className={cn("flex flex-col", fromMember ? "items-start" : "items-end")}>
              <div
                className={cn(
                  "max-w-[85%] rounded-2xl px-4 py-3 text-sm",
                  fromMember && "bg-paper text-ink rounded-ss-sm",
                  m.sender === "admin" && !m.internal && "bg-brand rounded-se-sm text-white",
                  m.internal && "border-gold/40 bg-gold-soft text-ink rounded-se-sm border border-dashed",
                  m.sender === "system" && "text-muted bg-transparent italic",
                )}
              >
                {m.internal && (
                  <p className="text-warning mb-1 flex items-center gap-1 text-[11px] font-semibold tracking-wide uppercase">
                    <Lock className="size-3" aria-hidden />
                    {t("internalNote")}
                  </p>
                )}
                <p className="whitespace-pre-line [overflow-wrap:anywhere]" dir="auto">
                  {m.body}
                </p>
                {m.attachments.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {m.attachments.map((a) => (
                      <a key={a.id} href={a.url} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg border border-black/10 hover:opacity-90">
                        {/* eslint-disable-next-line @next/next/no-img-element -- a signed link to the member's private picture */}
                        <img src={a.previewUrl} alt={t("picture")} className="h-28 w-auto object-cover" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
              <p className="text-muted mt-1 px-1 text-[12px]">
                {fromMember ? ticket.member.name : m.sender === "admin" ? (m.adminName ?? t("team")) : t("system")} · {when(m.at)}
              </p>
              {m.delivery && <p className="text-muted px-1 text-[11px]">{delivery(m.delivery)}</p>}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

/** Reply to the member (in their app, by push and email) or add an internal note. */
function Composer({ ticket }) {
  const t = useTranslations("feedback");
  const errorMessage = useErrorMessage();
  const reply = useReplyTicket();
  const note = useNoteTicket();
  const [mode, setMode] = useState("reply");
  const [text, setText] = useState("");
  const [after, setAfter] = useState("waiting_member");
  const busy = reply.isPending || note.isPending;
  const closed = ticket.status === "closed";

  const send = () => {
    const message = text.trim();
    if (!message) return;
    const done = {
      onSuccess: () => {
        setText("");
        toast.success(mode === "reply" ? t("replySent") : t("noteSaved"));
      },
      onError: (err) => toast.error(errorMessage(err)),
    };
    if (mode === "reply") reply.mutate({ id: ticket.id, message, status: after }, done);
    else note.mutate({ id: ticket.id, message }, done);
  };

  return (
    <Panel className="overflow-hidden">
      <div role="tablist" className="border-line flex gap-1 border-b px-3 pt-3">
        {[
          ["reply", Send, t("composer.reply")],
          ["note", StickyNote, t("composer.note")],
        ].map(([key, Icon, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={mode === key}
            onClick={() => setMode(key)}
            className={cn(
              "-mb-px inline-flex cursor-pointer items-center gap-1.5 border-b-2 px-3 pb-2.5 text-[13.5px] font-semibold",
              mode === key ? "border-brand text-brand" : "text-muted hover:text-ink border-transparent",
            )}
          >
            <Icon className="size-4" aria-hidden />
            {label}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-3 p-5">
        {mode === "reply" && closed ? (
          <p className="text-muted text-sm">{t("composer.closed")}</p>
        ) : (
          <>
            <p className="text-muted text-[13px]">{mode === "reply" ? t("composer.replyHint", { name: ticket.member.name }) : t("composer.noteHint")}</p>
            <textarea
              rows={5}
              maxLength={5000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={mode === "reply" ? t("composer.replyPlaceholder") : t("composer.notePlaceholder")}
              aria-label={mode === "reply" ? t("composer.reply") : t("composer.note")}
              className={cn(controlClass, "h-auto py-2", mode === "note" && "bg-gold-soft/40")}
              dir="auto"
            />
            <div className="flex flex-wrap items-end justify-between gap-3">
              {mode === "reply" ? (
                <Field label={t("composer.after")} htmlFor="fb-after">
                  <Select id="fb-after" value={after} onChange={(e) => setAfter(e.target.value)} className="w-auto min-w-52">
                    {["waiting_member", "in_progress", "resolved", "closed"].map((s) => (
                      <option key={s} value={s}>
                        {t(`status.${s}`)}
                      </option>
                    ))}
                  </Select>
                </Field>
              ) : (
                <span />
              )}
              <Button onClick={send} loading={busy} disabled={!text.trim()}>
                {mode === "reply" ? <Send className="size-4" aria-hidden /> : <StickyNote className="size-4" aria-hidden />}
                {mode === "reply" ? t("composer.send") : t("composer.saveNote")}
              </Button>
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}

function TicketSettings({ ticket }) {
  const t = useTranslations("feedback");
  const errorMessage = useErrorMessage();
  const update = useUpdateTicket();
  const { data: assignees } = useTicketAssignees();
  const start = { status: ticket.status, priority: ticket.priority, category: ticket.category, assignedTo: ticket.assignedTo?.id ?? "" };
  const [form, setForm] = useState(start);
  const changed = Object.keys(start).filter((k) => form[k] !== start[k]);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const save = () =>
    update.mutate(
      { id: ticket.id, ...Object.fromEntries(changed.map((k) => [k, k === "assignedTo" ? form[k] || null : form[k]])) },
      { onSuccess: () => toast.success(t("saved")), onError: (err) => toast.error(errorMessage(err)) },
    );
  const select = (key, label, options) => (
    <Field label={label} htmlFor={`fb-${key}`}>
      <Select id={`fb-${key}`} value={form[key]} onChange={set(key)}>
        {options}
      </Select>
    </Field>
  );
  return (
    <Panel className="flex flex-col gap-3 p-5">
      <h2 className="text-ink text-[15px] font-semibold">{t("settings")}</h2>
      {select("status", t("columns.status"), STATUSES.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>))}
      {select("priority", t("columns.priority"), PRIORITIES.map((p) => <option key={p} value={p}>{t(`priority.${p}`)}</option>))}
      {select("category", t("columns.category"), CATEGORIES.map((c) => <option key={c} value={c}>{t(`category.${c}`)}</option>))}
      {select("assignedTo", t("columns.assigned"), [
        <option key="" value="">
          {t("unassigned")}
        </option>,
        ...(assignees?.items ?? []).map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        )),
      ])}
      <Button onClick={save} disabled={changed.length === 0} loading={update.isPending}>
        {t("saveChanges")}
      </Button>
    </Panel>
  );
}

function MemberPanel({ ticket }) {
  const t = useTranslations("feedback");
  const tm = useTranslations("members.status");
  const format = useFormatter();
  const m = ticket.member;
  const d = ticket.device;
  const row = (label, value, ltr) => (
    <div className="flex justify-between gap-3 py-1 text-[13px]">
      <span className="text-muted">{label}</span>
      <span className="text-ink min-w-0 text-end [overflow-wrap:anywhere]" dir={ltr ? "ltr" : undefined}>
        {value || "—"}
      </span>
    </div>
  );
  return (
    <Panel className="p-5">
      <h2 className="text-ink mb-2 text-[15px] font-semibold">{t("member")}</h2>
      <Link href={`/members/${m.id}`} className="text-brand text-sm font-semibold hover:underline">
        {m.name}
      </Link>
      <div className="divide-line mt-2 divide-y">
        {row(t("fields.email"), m.email, true)}
        {row(t("fields.phone"), m.phone, true)}
        {row(t("fields.card"), [m.cardType?.name, formatCardNumber(m.cardNumber)].filter(Boolean).join(" · "))}
        {row(t("fields.memberStatus"), tm(m.status))}
        {row(t("fields.memberSince"), format.dateTime(new Date(m.memberSince), { dateStyle: "medium" }))}
      </div>
      <h3 className="text-ink mt-4 mb-1 flex items-center gap-1.5 text-[13px] font-semibold">
        <Smartphone className="size-3.5" aria-hidden />
        {t("sentFrom")}
      </h3>
      <p className="text-muted text-[13px]">{[d.platform, d.model, d.os, d.appVersion && `${t("appVersionLabel")} ${d.appVersion}`].filter(Boolean).join(" · ") || "—"}</p>
      {ticket.otherTickets.length > 0 && (
        <>
          <h3 className="text-ink mt-4 mb-1 text-[13px] font-semibold">{t("otherTickets", { count: ticket.otherTickets.length })}</h3>
          <ul className="flex flex-col gap-1.5">
            {ticket.otherTickets.map((o) => (
              <li key={o.id} className="flex items-center gap-2 text-[13px]">
                <Link href={`/feedback/${o.id}`} className="hover:text-brand min-w-0 flex-1 truncate hover:underline">
                  <span className="text-muted font-mono">{o.ticket}</span> {o.subject}
                </Link>
                <StatusBadge status={o.status} />
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );
}

function ActivityPanel({ ticket }) {
  const t = useTranslations("feedback");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const value = (action, v) => (v ? (action === "status" ? t(`status.${v}`) : action === "priority" ? t(`priority.${v}`) : action === "category" ? t(`category.${v}`) : v) : t("nobody"));
  return (
    <Panel className="p-5">
      <h2 className="text-ink mb-2 text-[15px] font-semibold">{t("activity.title")}</h2>
      <ul className="flex flex-col gap-2 text-[13px]">
        {ticket.activity.map((a, i) => (
          <li key={i}>
            <span className="text-ink">
              {a.action === "reopened"
                ? t("activity.reopened")
                : t("activity.changed", { by: a.by ?? t("team"), what: t(`activity.${a.action}`), from: value(a.action, a.from), to: value(a.action, a.to) })}
            </span>
            <span className="text-muted block text-[12px]" title={format.dateTime(new Date(a.at), { dateStyle: "medium", timeStyle: "short" })}>
              {format.relativeTime(new Date(a.at), now)}
            </span>
          </li>
        ))}
        <li>
          <span className="text-ink">{t("activity.created", { name: ticket.member.name })}</span>
          <span className="text-muted block text-[12px]">{format.dateTime(new Date(ticket.createdAt), { dateStyle: "medium", timeStyle: "short" })}</span>
        </li>
      </ul>
    </Panel>
  );
}
