"use client";

import { useEffect, useRef, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AlertCircle, ArrowDown, ArrowUp, HelpCircle, Lock, Pencil, Plus, RotateCcw, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { BilingualPointsField } from "@/components/ui/bilingual-points-field";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, controlClass } from "@/components/ui/input";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { PasswordDialog } from "@/components/ui/password-dialog";
import { DragHandle, useRowDrag } from "@/components/ui/row-drag";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Switch } from "@/components/ui/switch";
import { Table, Td, Th } from "@/components/ui/table";
import { useAuth } from "@/features/auth/auth-provider";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import {
  useCreateArticle,
  useDeleteArticle,
  useHelpArticles,
  useOrderArticles,
  useRestoreSupportContact,
  useSaveSupportContact,
  useSupportContact,
  useUpdateArticle,
} from "../hooks/use-support";

const textarea = cn(controlClass, "h-auto min-h-24 py-2 leading-relaxed");

/** The app's Help & Support: the questions members tap, and the Contact Support screen. */
export function SupportView() {
  const t = useTranslations("support");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="flex flex-col gap-5">
        <QuestionsPanel />
        <ContactPanel />
      </div>
    </>
  );
}

function QuestionsPanel() {
  const t = useTranslations("support");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, refetch } = useHelpArticles();
  const update = useUpdateArticle();
  const remove = useDeleteArticle();
  const order = useOrderArticles();
  const [editing, setEditing] = useState(undefined); // undefined closed, null new, object edit
  const [deleting, setDeleting] = useState(null);
  const [deleteError, setDeleteError] = useState(null);
  const items = data?.items ?? [];
  const ids = items.map((a) => a.id);
  const undoToast = useRef(null);
  // Every move can be undone for 30 seconds (the order as it was before that move)
  const saveOrder = (next) => {
    const before = ids;
    order.mutate(next, {
      onSuccess: () => {
        if (undoToast.current) toast.dismiss(undoToast.current);
        undoToast.current = toast.success(t("questions.moved"), {
          duration: 30_000,
          action: {
            label: (
              <span className="inline-flex items-center gap-1">
                <Undo2 className="size-3.5" aria-hidden />
                {t("questions.undo")}
              </span>
            ),
            onClick: () => order.mutate(before, { onSuccess: () => toast.success(t("questions.undone")), onError: (err) => toast.error(errorMessage(err)) }),
          },
        });
      },
      onError: (err) => toast.error(errorMessage(err)),
    });
  };
  const drag = useRowDrag(ids, saveOrder, { disabled: order.isPending });
  const move = (id, step) => {
    const next = [...ids];
    const i = next.indexOf(id);
    if (!next[i + step]) return;
    [next[i], next[i + step]] = [next[i + step], next[i]];
    saveOrder(next);
  };

  return (
    <Panel>
      <PanelHeader
        title={t("questions.title")}
        description={t("questions.description")}
        actions={
          <Button onClick={() => setEditing(null)}>
            <Plus className="size-4" aria-hidden />
            {t("questions.add")}
          </Button>
        }
      />
      {isPending ? (
        <div className="grid h-32 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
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
      ) : items.length === 0 ? (
        <StateMessage icon={HelpCircle} title={t("questions.empty")} />
      ) : (
        <ul className="divide-line divide-y">
          {items.map((a, i) => (
            <li key={a.id} {...drag.rowProps(a.id)} className={cn("flex items-center gap-3 px-5 py-3", drag.rowProps(a.id).className)}>
              <DragHandle {...drag.handleProps(a.id)} label={t("questions.dragLabel", { question: a.question })} disabled={order.isPending} />
              <div className="min-w-0 flex-1">
                <p className="text-ink font-medium">{a.question}</p>
                <p className="text-muted truncate text-[13px]">{a.answerEn}</p>
              </div>
              {!a.isActive && <Badge tone="neutral">{t("questions.hidden")}</Badge>}
              <Switch
                checked={a.isActive}
                label={t("questions.showLabel", { question: a.question })}
                disabled={update.isPending}
                onChange={(isActive) => update.mutate({ id: a.id, isActive }, { onError: (err) => toast.error(errorMessage(err)) })}
              />
              <Button variant="ghost" size="icon" onClick={() => move(a.id, -1)} disabled={i === 0 || order.isPending} aria-label={t("questions.up", { question: a.question })}>
                <ArrowUp className="size-4" />
              </Button>
              <Button variant="ghost" size="icon" onClick={() => move(a.id, 1)} disabled={i === items.length - 1 || order.isPending} aria-label={t("questions.down", { question: a.question })}>
                <ArrowDown className="size-4" />
              </Button>
              <Button variant="ghost" size="icon" onClick={() => setEditing(a)} aria-label={t("questions.editLabel", { question: a.question })}>
                <Pencil className="size-4" />
              </Button>
              <Button variant="ghost" size="icon" className="text-danger hover:bg-danger-soft" onClick={() => setDeleting(a)} aria-label={t("questions.deleteLabel", { question: a.question })}>
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {editing !== undefined && <QuestionDialog article={editing} onClose={() => setEditing(undefined)} />}
      <PasswordDialog
        open={Boolean(deleting)}
        title={t("questions.deleteTitle")}
        description={deleting?.question}
        error={deleteError}
        pending={remove.isPending}
        confirmLabel={t("questions.delete")}
        danger
        onClose={() => {
          setDeleting(null);
          setDeleteError(null);
        }}
        onSubmit={(password) =>
          remove.mutate(
            { id: deleting.id, password },
            {
              onSuccess: () => {
                toast.success(t("questions.deleted"));
                setDeleting(null);
                setDeleteError(null);
              },
              onError: (err) => setDeleteError(errorMessage(err)),
            },
          )
        }
      >
        <p className="text-muted text-sm">{t("questions.deleteText")}</p>
      </PasswordDialog>
    </Panel>
  );
}

function QuestionDialog({ article, onClose }) {
  const t = useTranslations("support");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const create = useCreateArticle();
  const update = useUpdateArticle();
  const [v, setV] = useState({
    questionEn: article?.questionEn ?? "",
    questionAr: article?.questionAr ?? "",
    answerEn: article?.answerEn ?? "",
    answerAr: article?.answerAr ?? "",
    isActive: article?.isActive ?? true,
  });
  const [error, setError] = useState(null);
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const submit = (e) => {
    e.preventDefault();
    if (!v.questionEn.trim() || !v.questionAr.trim() || !v.answerEn.trim() || !v.answerAr.trim()) return setError(t("questions.required"));
    const done = {
      onSuccess: () => {
        toast.success(t(article ? "questions.saved" : "questions.added"));
        onClose();
      },
      onError: (err) => setError(errorMessage(err)),
    };
    if (article) update.mutate({ id: article.id, ...v }, done);
    else create.mutate(v, done);
  };
  return (
    <Dialog open onClose={onClose} title={article ? t("questions.editTitle") : t("questions.addTitle")} closeLabel={tc("close")} wide>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("questions.questionEn")} htmlFor="faq-q-en">
            <Input id="faq-q-en" dir="ltr" maxLength={200} value={v.questionEn} onChange={set("questionEn")} />
          </Field>
          <Field label={t("questions.questionAr")} htmlFor="faq-q-ar">
            <Input id="faq-q-ar" dir="rtl" lang="ar" maxLength={200} value={v.questionAr} onChange={set("questionAr")} />
          </Field>
          <Field label={t("questions.answerEn")} htmlFor="faq-a-en">
            <textarea id="faq-a-en" dir="ltr" rows={5} maxLength={4000} className={textarea} value={v.answerEn} onChange={set("answerEn")} />
          </Field>
          <Field label={t("questions.answerAr")} htmlFor="faq-a-ar">
            <textarea id="faq-a-ar" dir="rtl" lang="ar" rows={5} maxLength={4000} className={textarea} value={v.answerAr} onChange={set("answerAr")} />
          </Field>
        </div>
        <label className="flex items-center gap-2.5 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--color-brand)]" checked={v.isActive} onChange={(e) => setV((s) => ({ ...s, isActive: e.target.checked }))} />
          {t("questions.isActive")}
        </label>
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

const fromData = (d) => ({ email: d.email, titleEn: d.titleEn, titleAr: d.titleAr, textEn: d.textEn, textAr: d.textAr, tipsEn: d.tipsEn, tipsAr: d.tipsAr });
const domainOf = (email) => email.split("@")[1] ?? "";

/**
 * The Contact Support screen. Locked until "Edit"; saving asks for the password; only the super
 * admin can change the email, typed twice, and another domain is confirmed again. Every save is kept
 * below, and an earlier one can be put back.
 */
function ContactPanel() {
  const t = useTranslations("support");
  const tc = useTranslations("common");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const { isSuperAdmin } = useAuth();
  const { data } = useSupportContact();
  const save = useSaveSupportContact();
  const [confirm, confirmDialog] = useConfirm();
  const [v, setV] = useState(null);
  const [editing, setEditing] = useState(false);
  const [emailConfirm, setEmailConfirm] = useState("");
  const [error, setError] = useState(null);
  const [ask, setAsk] = useState(null);
  useEffect(() => {
    if (data) setV(fromData(data));
  }, [data]);
  if (!v) {
    return (
      <Panel>
        <div className="grid h-32 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      </Panel>
    );
  }
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const emailChanged = v.email.trim().toLowerCase() !== data.email;
  const tipRows = () =>
    Array.from({ length: Math.max(v.tipsEn.length, v.tipsAr.length) }, (_, i) => [(v.tipsEn[i] ?? "").trim(), (v.tipsAr[i] ?? "").trim()]).filter(([en, ar]) => en || ar);
  const payload = () => ({ ...v, email: v.email.trim().toLowerCase(), tipsEn: tipRows().map((r) => r[0]), tipsAr: tipRows().map((r) => r[1]) });

  const cancel = () => {
    setV(fromData(data));
    setEmailConfirm("");
    setError(null);
    setEditing(false);
  };
  const submit = (e) => {
    e.preventDefault();
    setError(null);
    if (!/^\S+@\S+\.\S+$/.test(v.email.trim())) return setError(t("contact.emailInvalid"));
    if (emailChanged && emailConfirm.trim().toLowerCase() !== v.email.trim().toLowerCase()) return setError(t("contact.emailMismatch"));
    if (!v.titleEn.trim() || !v.titleAr.trim()) return setError(t("contact.titleRequired"));
    // Each tip in both languages (the app shows the one in its language)
    const rows = Math.max(v.tipsEn.length, v.tipsAr.length);
    for (let i = 0; i < rows; i++) if (Boolean((v.tipsEn[i] ?? "").trim()) !== Boolean((v.tipsAr[i] ?? "").trim())) return setError(t("contact.tipBothLanguages"));
    setAsk({});
  };
  const send = (password, allowDomainChange = false) =>
    save.mutate(
      { ...payload(), password, emailConfirm: emailChanged ? emailConfirm.trim().toLowerCase() : undefined, allowDomainChange },
      {
        onSuccess: () => {
          setAsk(null);
          setEditing(false);
          setEmailConfirm("");
          toast.success(t("contact.saved"));
        },
        onError: async (err) => {
          if (err.code !== "SUPPORT_EMAIL_DOMAIN_CHANGED") return setAsk((a) => a && { error: errorMessage(err) });
          // Another domain is rarely meant (a typo like .con): ask a second time
          setAsk(null);
          const ok = await confirm({
            title: t("contact.domainTitle"),
            description: t("contact.domainBody", { from: domainOf(data.email), to: domainOf(v.email.trim().toLowerCase()) }),
            confirmLabel: t("contact.domainConfirm"),
          });
          if (ok) send(password, true);
        },
      },
    );

  return (
    <Panel>
      <PanelHeader
        title={t("contact.title")}
        description={t("contact.description")}
        actions={
          !editing && (
            <Button variant="secondary" onClick={() => setEditing(true)}>
              <Pencil className="size-4" aria-hidden />
              {t("contact.edit")}
            </Button>
          )
        }
      />
      <form onSubmit={submit} noValidate className="flex flex-col gap-4 p-5">
        {data.updatedBy && (
          <p className="text-muted text-[12.5px]">
            {t("contact.lastChanged", { name: data.updatedBy, when: format.dateTime(new Date(data.updatedAt), { dateStyle: "medium", timeStyle: "short" }) })}
          </p>
        )}
        {!editing && (
          <p className="text-muted flex items-center gap-2 text-[13px]">
            <Lock className="size-3.5" aria-hidden />
            {t("contact.locked")}
          </p>
        )}
        <fieldset disabled={!editing} className="contents">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("contact.email")} htmlFor="support-email" hint={isSuperAdmin ? t("contact.emailHint") : t("contact.emailSuperAdminOnly")}>
              <Input id="support-email" type="email" dir="ltr" value={v.email} onChange={set("email")} disabled={!isSuperAdmin} />
            </Field>
            {editing && emailChanged && (
              <Field label={t("contact.emailAgain")} htmlFor="support-email-again" hint={t("contact.emailAgainHint")}>
                <Input id="support-email-again" type="email" dir="ltr" autoComplete="off" value={emailConfirm} onChange={(e) => setEmailConfirm(e.target.value)} onPaste={(e) => e.preventDefault()} />
              </Field>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("contact.titleEn")} htmlFor="support-title-en">
              <Input id="support-title-en" dir="ltr" maxLength={100} value={v.titleEn} onChange={set("titleEn")} />
            </Field>
            <Field label={t("contact.titleAr")} htmlFor="support-title-ar">
              <Input id="support-title-ar" dir="rtl" lang="ar" maxLength={100} value={v.titleAr} onChange={set("titleAr")} />
            </Field>
            <Field label={t("contact.textEn")} htmlFor="support-text-en">
              <textarea id="support-text-en" dir="ltr" rows={3} maxLength={500} className={textarea} value={v.textEn} onChange={set("textEn")} />
            </Field>
            <Field label={t("contact.textAr")} htmlFor="support-text-ar">
              <textarea id="support-text-ar" dir="rtl" lang="ar" rows={3} maxLength={500} className={textarea} value={v.textAr} onChange={set("textAr")} />
            </Field>
            <BilingualPointsField
              label={t("contact.tips")}
              hint={t("contact.tipsHint")}
              en={v.tipsEn}
              ar={v.tipsAr}
              onChange={(tipsEn, tipsAr) => setV((s) => ({ ...s, tipsEn, tipsAr }))}
              max={10}
              labels={{ en: t("contact.english"), ar: t("contact.arabic") }}
              addLabel={t("contact.addTip")}
              pointLabel={(n, language) => t("contact.tipIn", { n, language })}
              removeLabel={(n) => t("contact.removeTip", { n })}
              placeholders={{ en: "Write from the email on your account.", ar: "راسلنا من البريد المسجل في حسابك." }}
              className="sm:col-span-2"
            />
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
        {editing && (
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={cancel}>
              {tc("cancel")}
            </Button>
            <Button type="submit">{tc("save")}</Button>
          </div>
        )}
      </form>
      <ContactHistory items={data.history} />
      <PasswordDialog
        open={Boolean(ask)}
        title={t("contact.saveTitle")}
        description={emailChanged ? t("contact.saveEmailBody", { email: v.email.trim().toLowerCase() }) : t("contact.saveBody")}
        error={ask?.error}
        pending={save.isPending}
        confirmLabel={tc("save")}
        onClose={() => setAsk(null)}
        onSubmit={(password) => send(password)}
      />
      {confirmDialog}
    </Panel>
  );
}

/** Every save of the box, newest first (the first is what's live); an earlier one can be put back. */
function ContactHistory({ items }) {
  const t = useTranslations("support");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const restore = useRestoreSupportContact();
  const [confirm, confirmDialog] = useConfirm();
  const [ask, setAsk] = useState(null);
  const when = (h) => format.dateTime(new Date(h.changedAt), { dateStyle: "medium", timeStyle: "short" });
  const send = (row, password, allowDomainChange = false) =>
    restore.mutate(
      { id: row.id, password, allowDomainChange },
      {
        onSuccess: () => {
          setAsk(null);
          toast.success(t("contact.restored"));
        },
        onError: async (err) => {
          if (err.code !== "SUPPORT_EMAIL_DOMAIN_CHANGED") return setAsk((a) => a && { ...a, error: errorMessage(err) });
          setAsk(null);
          const ok = await confirm({ title: t("contact.domainTitle"), description: errorMessage(err), confirmLabel: t("contact.domainConfirm") });
          if (ok) send(row, password, true);
        },
      },
    );
  if (!items?.length) return null;
  return (
    <div className="border-line border-t px-5 py-4">
      <h3 className="text-ink mb-2 text-sm font-semibold">{t("contact.history")}</h3>
      <div className="border-line overflow-hidden rounded-xl border">
        <Table dense>
          <thead>
            <tr>
              <Th>{t("contact.historyWhen")}</Th>
              <Th>{t("contact.email")}</Th>
              <Th>{t("contact.titleEn")}</Th>
              <Th>{t("contact.historyBy")}</Th>
              <Th className="w-px" />
            </tr>
          </thead>
          <tbody>
            {items.map((h, i) => (
              <tr key={h.id}>
                <Td className="text-[13px] whitespace-nowrap">{when(h)}</Td>
                <Td className="text-[13px]" dir="ltr">
                  {h.email}
                </Td>
                <Td className="max-w-56 truncate text-[13px]">{h.titleEn}</Td>
                <Td className="text-[13px]">{h.changedBy ?? "—"}</Td>
                <Td>
                  {i === 0 ? (
                    <Badge tone="success">{t("contact.live")}</Badge>
                  ) : (
                    <Button variant="ghost" size="sm" onClick={() => setAsk({ row: h })}>
                      <RotateCcw className="size-3.5" aria-hidden />
                      {t("contact.restore")}
                    </Button>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
      <PasswordDialog
        open={Boolean(ask)}
        title={ask ? t("contact.restoreTitle", { when: when(ask.row) }) : ""}
        description={ask ? t("contact.restoreBody", { email: ask.row.email }) : ""}
        error={ask?.error}
        pending={restore.isPending}
        confirmLabel={t("contact.restore")}
        onClose={() => setAsk(null)}
        onSubmit={(password) => send(ask.row, password)}
      />
      {confirmDialog}
    </div>
  );
}
