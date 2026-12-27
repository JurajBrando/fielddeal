/** The tabs of the desk's pages, for their addresses: read on the server as well. */
import type { ContactState } from "./deskTypes";

export const CONTACT_STATES: readonly ContactState[] = ["ready", "waiting", "sent", "manual", "other"];
export type DailyTab = "found" | "jobs" | "pages";
export const DAILY_TABS: readonly DailyTab[] = ["found", "jobs", "pages"];
export type BrandTab = "brands" | "found" | "jobs";
export const BRAND_TABS: readonly BrandTab[] = ["brands", "found", "jobs"];
