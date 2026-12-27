/** What Management shows, read in one go from the database this app, the ERP and B2B share (supabase/migrations/…_management.sql). */
import { useQuery } from "@tanstack/react-query";
import { supabase, unwrap } from "@/lib/api";
import { msg } from "@/lib/i18n";
import { useSession } from "@/lib/session";

export type AppName = "own" | "fsm" | "erp" | "b2b";
export const APP_NAMES: Record<AppName, string> = { own: msg("Mine"), fsm: msg("Field"), erp: "ERP", b2b: "B2B" }; // i18n-ignore

export interface Today {
  today: string; erp: boolean; b2b: boolean; drafts: number; waiting: number; problems: number;
  visits: Array<{ id: string; title: string; starts_at: string | null; ends_at: string | null; status: string; job_id: string | null; client_id: string | null; client: string | null; address: string | null; crew: string | null }>;
  overdue: Array<{ id: string; number: number; due_on: string; days: number; balance_due: number; client_id: string; client: string }>;
  quotes: Array<{ id: string; number: number; title: string; total: number; sent_at: string; status: string; client_id: string; client: string }>;
  requests: Array<{ id: string; title: string; source: string; created_at: string; client_id: string; client: string }>;
  replies: Array<{ record_id: string; person_id: string; name: string | null; company: string | null; channel: string | null; words: string | null; at: string; category: string | null; client_id: string | null }>;
  bills: Array<{ id: number; number: string | null; vendor: string | null; due_on: string | null; owed: number }>;
}
export interface Customers {
  people: Array<{ id: string; name: string | null; company: string | null; email: string | null; category: string | null; last_at: string | null }>;
  customers: Array<{ id: string; name: string; email: string | null; phone: string | null; status: string; owed: number; invoiced: number; jobs: number; last_at: string; in_b2b: boolean; in_erp: boolean }>;
}
export interface Event { at: string; app: AppName; kind: string; what: string | null; words?: string | null; amount?: number | null; link: string | null }
export interface Customer {
  client: { id: string; name: string; company: string | null; email: string | null; phone: string | null; status: string; since: string; ico: string | null };
  totals: { quoted: number; invoiced: number; paid: number; owed: number; costs: number };
  tasks: Array<{ id: string; title: string; due_on: string | null; app: AppName }>;
  events: Event[];
}
interface Sum { count: number; total: number }
export interface Money {
  pipeline: { leads: number; requests: number; drafts: Sum; sent: Sum; approved: Sum };
  work: Array<{ id: string; number: number; title: string; client: string; value: number; invoiced: number; costs: number }>;
  owed: { total: number; late: number; late30: number };
  bills: { total: number; late: number };
  orders: number; bank: number | null; erp: boolean; b2b: boolean;
  months: Array<{ month: string; invoiced: number; paid: number; costs: number }>;
}

type Read = "management_today" | "management_customers" | "management_customer" | "management_money";
/** Read again every minute and whenever the window is looked at, since the other two apps change it too. */
export function useManagement<T>(what: Read, more: Record<string, string> = {}) {
  const { company } = useSession();
  return useQuery({
    queryKey: ["management", company.id, what, more],
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    queryFn: async () => unwrap(await supabase().rpc(what as "management_money", { p_company: company.id, ...more })) as unknown as T,
  });
}
