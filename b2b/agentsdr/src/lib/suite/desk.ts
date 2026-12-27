import "server-only";

import { askSigned } from "./finder";

/** The lead desk beside FieldDeal (finder/desk, Lead Studio's lead work): contact forms, signals, offers, daily jobs, brands, email checks and big files. */
export const askDesk = <T = Record<string, unknown>>(action: string, given: object = {}, timeout = 180_000) => askSigned<T & { ok: boolean; error?: string }>(`desk/${action}`, given, timeout);
