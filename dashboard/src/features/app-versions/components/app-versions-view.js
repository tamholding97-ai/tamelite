"use client";

import { useEffect, useState } from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Lock,
  Pencil,
  RotateCcw,
  Smartphone,
} from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { controlClass, Input } from "@/components/ui/input";
import { Panel } from "@/components/ui/panel";
import { Spinner } from "@/components/ui/spinner";
import { StateMessage } from "@/components/ui/state-message";
import { Table, Td, Th } from "@/components/ui/table";
import { useErrorMessage } from "@/hooks/use-error-message";
import { cn } from "@/lib/cn";
import { useAppVersions, useRestoreAppVersion, useSaveAppVersion } from "../hooks/use-app-versions";

const VERSION = /^\d{1,4}(\.\d{1,4}){0,3}$/;
const NAMES = { android: "Android", ios: "iOS" };
// The store each platform's link must point to (the API checks the same)
const STORES = {
  android: /^https:\/\/play\.google\.com\//,
  ios: /^https:\/\/(apps|itunes)\.apple\.com\//,
};

/** -1 / 0 / 1 like a sort comparator ("2.10" is after "2.9"; "2.4.1+45" counts as 2.4.1). */
export function compareVersions(a, b) {
  const parts = (v) =>
    v
      .split(/[+-]/)[0]
      .split(".")
      .map((n) => Number.parseInt(n, 10) || 0);
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** Phones (and members) on a version older than `version`; phones that didn't say aren't counted. */
const olderThan = (usage, version) =>
  usage
    .filter((u) => u.version && compareVersions(u.version, version) < 0)
    .reduce((sum, u) => ({ devices: sum.devices + u.devices, members: sum.members + u.members }), {
      devices: 0,
      members: 0,
    });

/**
 * Super Admin -> App versions: per platform, the latest version in the store (older apps may update),
 * the minimum version (older apps must update before they can be used), the store link and a note. The
 * app reads them from GET /app/version within half a minute. Beside each, which versions members'
 * phones run, so a new minimum's effect is clear before saving. Every save is kept below.
 */
export function AppVersionsView() {
  const t = useTranslations("appVersions");
  const tc = useTranslations("common");
  const errorMessage = useErrorMessage();
  const { data, isPending, isError, error, refetch } = useAppVersions();

  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      {isPending ? (
        <div className="grid h-48 place-items-center">
          <Spinner label={tc("loading")} />
        </div>
      ) : isError ? (
        <Panel>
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
        </Panel>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid gap-5 xl:grid-cols-2">
            {data.platforms.map((p) => (
              // A new key after each save starts the form from what was saved
              <PlatformPanel key={`${p.platform}-${p.updatedAt}`} settings={p} />
            ))}
          </div>
          <History items={data.history} />
        </div>
      )}
    </>
  );
}

function PlatformPanel({ settings }) {
  const t = useTranslations("appVersions");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const save = useSaveAppVersion();
  const [confirm, confirmDialog] = useConfirm();
  const s = settings;
  const initial = {
    latestVersion: s.latestVersion ?? "",
    minVersion: s.minVersion ?? "",
    storeUrl: s.storeUrl ?? "",
    messageEn: s.messageEn ?? "",
    messageAr: s.messageAr ?? "",
  };
  const [v, setV] = useState(initial);
  // Locked until "Edit": nothing changes by a stray click or keystroke
  const [editing, setEditing] = useState(false);
  // The save dialog (password, and the version typed again when raising the minimum)
  const [ask, setAsk] = useState(null);
  const [errors, setErrors] = useState({});
  const set = (key) => (e) => setV((x) => ({ ...x, [key]: e.target.value }));
  const id = (key) => `${s.platform}-${key}`;
  const min = v.minVersion.trim();
  const latest = v.latestVersion.trim();
  const mustUpdate = min && VERSION.test(min) ? olderThan(s.usage, min) : null;
  // "Can update": older than the latest but not below the minimum (those must update)
  const canUpdate =
    latest && VERSION.test(latest)
      ? ((all) => ({
          devices: all.devices - (mustUpdate?.devices ?? 0),
          members: all.members - (mustUpdate?.members ?? 0),
        }))(olderThan(s.usage, latest))
      : null;
  const changed =
    !s.saved ||
    latest !== (s.latestVersion ?? "") ||
    min !== (s.minVersion ?? "") ||
    v.storeUrl.trim() !== (s.storeUrl ?? "") ||
    v.messageEn.trim() !== (s.messageEn ?? "") ||
    v.messageAr.trim() !== (s.messageAr ?? "");

  const check = () => {
    const e = {};
    if (latest && !VERSION.test(latest)) e.latestVersion = t("errors.version");
    if (min && !VERSION.test(min)) e.minVersion = t("errors.version");
    if (!e.latestVersion && !e.minVersion && min && latest && compareVersions(min, latest) > 0)
      e.minVersion = t("errors.minAfterLatest");
    if (v.storeUrl.trim() && !/^https:\/\/\S+$/.test(v.storeUrl.trim()))
      e.storeUrl = t("errors.storeUrl");
    else if (v.storeUrl.trim() && !STORES[s.platform].test(v.storeUrl.trim()))
      e.storeUrl = t(`errors.storeUrlPlatform.${s.platform}`);
    // A minimum above every version phones run would stop everyone: usually a typo
    const newest = s.usage.find((u) => u.version && VERSION.test(u.version))?.version;
    if (!e.minVersion && min && VERSION.test(min) && newest && compareVersions(min, newest) > 0)
      e.minVersion = t("errors.minTooHigh", { newest });
    if (v.messageEn.length > 300) e.messageEn = t("errors.message");
    if (v.messageAr.length > 300) e.messageAr = t("errors.message");
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const onSave = (e) => {
    e.preventDefault();
    if (!check()) return;
    // A new or higher minimum stops older apps: say how many, and have the version typed again
    const raisingMin = min && (!s.minVersion || compareVersions(min, s.minVersion) > 0);
    setAsk({
      description: raisingMin
        ? mustUpdate?.devices
          ? t("confirm.blocks", {
              version: min,
              devices: mustUpdate.devices,
              members: mustUpdate.members,
            })
          : t("confirm.blocksNone", { version: min })
        : t("confirm.plain"),
      typeVersion: raisingMin ? min : null,
    });
  };

  const submit = (password, allowLower = false) =>
    save.mutate(
      {
        platform: s.platform,
        latestVersion: latest || null,
        minVersion: min || null,
        storeUrl: v.storeUrl.trim() || null,
        messageEn: v.messageEn.trim() || null,
        messageAr: v.messageAr.trim() || null,
        password,
        allowLower,
      },
      {
        onSuccess: () => {
          setAsk(null);
          toast.success(t("saved", { platform: NAMES[s.platform] }));
        },
        onError: async (err) => {
          if (err.code !== "VERSION_LOWERED")
            return setAsk((a) => a && { ...a, error: errorMessage(err) });
          // Going back (or clearing one) is rarely meant: ask a second time
          setAsk(null);
          const ok = await confirm({
            title: t("lower.title"),
            description: t("lower.body"),
            confirmLabel: t("lower.confirm"),
          });
          if (ok) submit(password, true);
        },
      },
    );

  const cancel = () => {
    setV(initial);
    setErrors({});
    setEditing(false);
  };

  const textarea = cn(controlClass, "h-auto min-h-16 py-2");
  return (
    <Panel className="flex flex-col">
      <div className="border-line flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
        <h2 className="text-ink flex items-center gap-2 text-[16px] font-semibold">
          <Smartphone className="text-brand size-5" aria-hidden />
          {NAMES[s.platform]}
        </h2>
        <div className="flex items-center gap-3">
          {s.saved ? (
            <span className="text-muted text-[12.5px]">
              {t("savedBy", {
                name: s.updatedBy ?? "—",
                when: format.dateTime(new Date(s.updatedAt), {
                  dateStyle: "medium",
                  timeStyle: "short",
                }),
              })}
            </span>
          ) : (
            <Badge tone="warning">{t("notSaved")}</Badge>
          )}
          {!editing && (
            <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
              <Pencil className="size-3.5" aria-hidden />
              {t("edit")}
            </Button>
          )}
        </div>
      </div>

      <form onSubmit={onSave} noValidate className="flex flex-1 flex-col gap-4 p-5">
        {!s.saved && <p className="text-muted text-[13px]">{t("notSavedHint")}</p>}
        {!editing && (
          <p className="text-muted flex items-center gap-2 text-[13px]">
            <Lock className="size-3.5" aria-hidden />
            {t("locked")}
          </p>
        )}
        <fieldset disabled={!editing} className="contents">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t("fields.latest")}
              htmlFor={id("latest")}
              error={errors.latestVersion}
              hint={t("hints.latest")}
            >
              <Input
                id={id("latest")}
                dir="ltr"
                inputMode="decimal"
                placeholder="2.5.0"
                value={v.latestVersion}
                onChange={set("latestVersion")}
                aria-invalid={!!errors.latestVersion}
              />
            </Field>
            <Field
              label={t("fields.min")}
              htmlFor={id("min")}
              error={errors.minVersion}
              hint={t("hints.min")}
            >
              <Input
                id={id("min")}
                dir="ltr"
                inputMode="decimal"
                placeholder="2.0.0"
                value={v.minVersion}
                onChange={set("minVersion")}
                aria-invalid={!!errors.minVersion}
              />
            </Field>
          </div>

          {/* What these numbers mean for members' phones right now */}
          {(mustUpdate || canUpdate) && (
            <div className="flex flex-col gap-1.5 text-[13px]">
              {mustUpdate && (
                <p
                  className={cn(
                    "flex items-start gap-2",
                    mustUpdate.devices ? "text-danger" : "text-success",
                  )}
                >
                  {mustUpdate.devices ? (
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                  ) : (
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
                  )}
                  {mustUpdate.devices
                    ? t("impact.mustUpdate", {
                        version: min,
                        devices: mustUpdate.devices,
                        members: mustUpdate.members,
                      })
                    : t("impact.noneOlder", { version: min })}
                </p>
              )}
              {canUpdate && canUpdate.devices > 0 && (
                <p className="text-muted flex items-start gap-2">
                  <Smartphone className="mt-0.5 size-4 shrink-0" aria-hidden />
                  {t("impact.canUpdate", { version: latest, devices: canUpdate.devices })}
                </p>
              )}
            </div>
          )}

          <Field
            label={t("fields.storeUrl")}
            htmlFor={id("store")}
            error={errors.storeUrl}
            hint={t(`hints.store.${s.platform}`)}
          >
            <Input
              id={id("store")}
              dir="ltr"
              type="url"
              placeholder={
                s.platform === "ios"
                  ? "https://apps.apple.com/app/id…"
                  : "https://play.google.com/store/apps/details?id=…"
              }
              value={v.storeUrl}
              onChange={set("storeUrl")}
              aria-invalid={!!errors.storeUrl}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t("fields.messageEn")}
              htmlFor={id("msg-en")}
              error={errors.messageEn}
              hint={t("hints.message")}
            >
              <textarea
                id={id("msg-en")}
                dir="ltr"
                rows={2}
                maxLength={300}
                className={textarea}
                placeholder="Faster offers and a new map view."
                value={v.messageEn}
                onChange={set("messageEn")}
              />
            </Field>
            <Field label={t("fields.messageAr")} htmlFor={id("msg-ar")} error={errors.messageAr}>
              <textarea
                id={id("msg-ar")}
                dir="rtl"
                lang="ar"
                rows={2}
                maxLength={300}
                className={textarea}
                value={v.messageAr}
                onChange={set("messageAr")}
              />
            </Field>
          </div>
        </fieldset>

        <Usage usage={s.usage} min={mustUpdate ? min : null} latest={canUpdate ? latest : null} />

        {editing && (
          <div className="mt-auto flex justify-end gap-2">
            <Button variant="secondary" onClick={cancel}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={save.isPending || !changed}>
              {t("save")}
            </Button>
          </div>
        )}
      </form>
      <PasswordDialog
        open={Boolean(ask)}
        title={t("confirm.title", { platform: NAMES[s.platform] })}
        description={ask?.description}
        typeVersion={ask?.typeVersion}
        error={ask?.error}
        pending={save.isPending}
        confirmLabel={t("save")}
        onClose={() => setAsk(null)}
        onSubmit={(password) => submit(password)}
      />
      {confirmDialog}
    </Panel>
  );
}

/** Which app versions members' phones ran in the last 90 days, newest first, and what each must do. */
function Usage({ usage, min, latest }) {
  const t = useTranslations("appVersions");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const state = (version) => {
    if (!version) return null;
    if (min && compareVersions(version, min) < 0) return ["danger", t("states.mustUpdate")];
    if (latest && compareVersions(version, latest) < 0) return ["warning", t("states.canUpdate")];
    return ["success", t("states.upToDate")];
  };
  return (
    <div>
      <h3 className="text-ink mb-2 text-sm font-semibold">{t("usage.title")}</h3>
      {usage.length === 0 ? (
        <p className="text-muted text-[13px]">{t("usage.empty")}</p>
      ) : (
        <div className="border-line overflow-hidden rounded-xl border">
          <Table dense>
            <thead>
              <tr>
                <Th>{t("usage.version")}</Th>
                <Th>{t("usage.devices")}</Th>
                <Th>{t("usage.members")}</Th>
                <Th>{t("usage.lastSeen")}</Th>
                <Th>{t("usage.state")}</Th>
              </tr>
            </thead>
            <tbody>
              {usage.map((u) => {
                const s = state(u.version);
                return (
                  <tr key={u.version ?? "unknown"}>
                    <Td className="font-mono text-[13px]" dir="ltr">
                      {u.version ?? (
                        <span className="text-muted font-sans">{t("usage.unknown")}</span>
                      )}
                    </Td>
                    <Td className="tabular-nums">{format.number(u.devices)}</Td>
                    <Td className="tabular-nums">{format.number(u.members)}</Td>
                    <Td className="text-[13px] whitespace-nowrap">
                      {format.relativeTime(new Date(u.lastSeen), now)}
                    </Td>
                    <Td>
                      {s ? (
                        <Badge tone={s[0]}>{s[1]}</Badge>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </div>
      )}
    </div>
  );
}

/** Every save, newest first: who set what. */
function History({ items }) {
  const t = useTranslations("appVersions");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const restore = useRestoreAppVersion();
  const [confirm, confirmDialog] = useConfirm();
  const [ask, setAsk] = useState(null);
  const when = (h) =>
    format.dateTime(new Date(h.changedAt), { dateStyle: "medium", timeStyle: "short" });
  // Each platform's newest row is what's live now: nothing to restore there
  const current = new Set(["android", "ios"].map((p) => items.find((h) => h.platform === p)?.id));
  const restored = (row) => toast.success(t("restored", { platform: NAMES[row.platform] }));
  const submit = (password) => {
    const row = ask.row;
    restore.mutate(
      { id: row.id, password },
      {
        onSuccess: () => {
          setAsk(null);
          restored(row);
        },
        onError: async (err) => {
          if (err.code !== "VERSION_LOWERED")
            return setAsk((a) => a && { ...a, error: errorMessage(err) });
          // Restoring an older save usually lowers a version: ask a second time
          setAsk(null);
          const ok = await confirm({
            title: t("lower.title"),
            description: t("lower.body"),
            confirmLabel: t("lower.confirm"),
          });
          if (ok)
            restore.mutate(
              { id: row.id, password, allowLower: true },
              { onSuccess: () => restored(row), onError: (e) => toast.error(errorMessage(e)) },
            );
        },
      },
    );
  };
  return (
    <Panel>
      <div className="border-line border-b px-5 py-4">
        <h2 className="text-ink text-[16px] font-semibold">{t("history.title")}</h2>
      </div>
      {items.length === 0 ? (
        <p className="text-muted px-5 py-6 text-[13px]">{t("history.empty")}</p>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>{t("history.when")}</Th>
              <Th>{t("history.platform")}</Th>
              <Th>{t("fields.latest")}</Th>
              <Th>{t("fields.min")}</Th>
              <Th>{t("history.by")}</Th>
              <Th className="w-px" />
            </tr>
          </thead>
          <tbody>
            {items.map((h) => (
              <tr key={h.id}>
                <Td className="text-[13px] whitespace-nowrap">
                  {format.dateTime(new Date(h.changedAt), {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </Td>
                <Td>{NAMES[h.platform]}</Td>
                <Td className="font-mono text-[13px]" dir="ltr">
                  {h.latestVersion ?? "—"}
                </Td>
                <Td className="font-mono text-[13px]" dir="ltr">
                  {h.minVersion ?? "—"}
                </Td>
                <Td className="text-[13px]">{h.changedBy ?? "—"}</Td>
                <Td>
                  {current.has(h.id) ? (
                    <Badge tone="success">{t("history.live")}</Badge>
                  ) : (
                    <Button variant="ghost" size="sm" onClick={() => setAsk({ row: h })}>
                      <RotateCcw className="size-3.5" aria-hidden />
                      {t("restore")}
                    </Button>
                  )}
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
      <PasswordDialog
        open={Boolean(ask)}
        title={
          ask ? t("restoreTitle", { platform: NAMES[ask.row.platform], when: when(ask.row) }) : ""
        }
        description={
          ask
            ? t("restoreBody", {
                latest: ask.row.latestVersion ?? "—",
                min: ask.row.minVersion ?? "—",
              })
            : ""
        }
        error={ask?.error}
        pending={restore.isPending}
        confirmLabel={t("restore")}
        onClose={() => setAsk(null)}
        onSubmit={submit}
      />
      {confirmDialog}
    </Panel>
  );
}

/**
 * Saving or restoring versions: the super admin's password every time, and (raising the minimum)
 * the new minimum typed again, since it stops older apps.
 */
function PasswordDialog({
  open,
  title,
  description,
  typeVersion,
  error,
  pending,
  confirmLabel,
  onClose,
  onSubmit,
}) {
  const t = useTranslations("appVersions");
  const tc = useTranslations("common");
  const [password, setPassword] = useState("");
  const [typed, setTyped] = useState("");
  useEffect(() => {
    if (open) {
      setPassword("");
      setTyped("");
    }
  }, [open]);
  const ready = password && (!typeVersion || typed.trim() === typeVersion);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      closeLabel={tc("close")}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ready && !pending) onSubmit(password);
        }}
        className="flex flex-col gap-4"
      >
        {typeVersion && (
          <Field label={t("typeToConfirm", { version: typeVersion })} htmlFor="av-type">
            <Input
              id="av-type"
              dir="ltr"
              autoComplete="off"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={typeVersion}
            />
          </Field>
        )}
        <Field
          label={t("password.label")}
          htmlFor="av-password"
          hint={t("password.hint")}
          error={error}
        >
          <Input
            id="av-password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-invalid={Boolean(error)}
          />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {tc("cancel")}
          </Button>
          <Button type="submit" disabled={!ready || pending}>
            {pending && <Spinner />}
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
