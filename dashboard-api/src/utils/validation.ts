import { z } from "zod";

// Small zod building blocks shared by the modules.

export const uuid = z.string().uuid();

const blankToUndefined = (v: unknown) => (v === "" || v === null ? undefined : v);

/** Treats "" and missing query params the same. */
export const optionalQuery = <T extends z.ZodTypeAny>(schema: T) => z.preprocess(blankToUndefined, schema.optional());

/** Like optionalQuery, but falls back to `fallback` when the param is missing or empty. */
export const queryWithDefault = <T extends z.ZodTypeAny>(schema: T, fallback: z.input<T>) =>
  z.preprocess(blankToUndefined, schema.default(fallback));

export const email = z.string().trim().toLowerCase().min(1, "Email is required").max(254).email("Invalid email address");

export const isUuid = (value: string) => uuid.safeParse(value).success;

/** Escapes % and _ so user input is matched literally inside ILIKE. */
export const likePattern = (value: string) => `%${value.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export const toIso = (value: Date | string | null | undefined) =>
  value ? new Date(value).toISOString() : null;
