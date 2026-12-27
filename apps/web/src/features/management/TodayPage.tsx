/** Management → Today: what needs someone today, from field service, the ERP and B2B. */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { supabase, unwrap } from "@/lib/api";
import { formatDate, formatDay, formatMoneyCents, formatTime, timeAgo } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import { toast } from "@/lib/toast";
import { useManagement, type Today } from "./data";
import { Frame } from "./Frame";
import styles from "./management.module.css";

/** Makes a person B2B is talking to a customer, in all three apps, and opens their page. */
export function useMakeCustomer() {
  const { company } = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (person: string) => unwrap(await supabase().rpc("management_make_customer", { p_company: company.id, p_person: person })),
    onSuccess: (id) => {
      void queryClient.invalidateQueries({ queryKey: ["management", company.id] });
      toast.success(t("Added to your customers"));
      navigate(`/management/customers/${id}`);
    },
  });
}

export function TodayPage() {
  const { company } = useSession();
  const q = useManagement<Today>("management_today");
  const make = useMakeCustomer();
  const d = q.data;
  const nothing = d && !d.visits.length && !d.overdue.length && !d.quotes.length && !d.requests.length && !d.replies.length && !d.bills.length && !d.drafts;
  return (
    <Frame>
      <PageHeader title={t("Today")} lede={d ? formatDay(`${d.today}T12:00:00`) : undefined} />
      {q.isError && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.isPending && <Skeleton height={320} />}
      {d && d.problems > 0 && <p className="note note-warning">{t.plural(d.problems, { one: "{count} record couldn't be shared between the apps.", other: "{count} records couldn't be shared between the apps." })} {t("The ERP says why under Settings → Shared records.")} <Link to="/erp">{t("Open the ERP")}</Link></p>}
      {nothing && <EmptyState icon="check" title={t("Nothing needs you today")} />}
      {d && (
        <div className={styles.grid}>
          {d.visits.length > 0 && (
            <Section title={t("Visits today")} count={d.visits.length} action={<Link to="/schedule">{t("Schedule")}</Link>}>
              <ul className={styles.rows}>
                {d.visits.map((v) => (
                  <li key={v.id} className={styles.row}>
                    <span className={styles.when}>{v.starts_at ? formatTime(v.starts_at, company.timezone) : t("Any time")}</span>
                    <span className={styles.main}><Link to={v.job_id ? `/jobs/${v.job_id}` : "/schedule"}>{v.title}</Link><small>{[v.client, v.address, v.crew].filter(Boolean).join(" · ")}</small></span>
                    <span className={styles.side}>{v.status === "completed" ? t("Done") : v.status === "in_progress" ? t("Working") : v.status === "en_route" ? t("On the way") : ""}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {d.replies.length > 0 && (
            <Section title={t("Replies to answer")} count={d.replies.length} action={<Link to="/b2b">{t("Open B2B")}</Link>}>
              <ul className={styles.rows}>
                {d.replies.map((r) => (
                  <li key={r.record_id} className={styles.row}>
                    <span className={styles.main}>
                      {r.client_id ? <Link to={`/management/customers/${r.client_id}`}>{r.name}</Link> : <b>{r.name}</b>}{r.company && ` · ${r.company}`}
                      <small>{r.words}</small>
                      <small>{timeAgo(r.at)}</small>
                    </span>
                    {!r.client_id && <Button size="sm" disabled={make.isPending} onClick={() => make.mutate(r.person_id)}>{t("Make a customer")}</Button>}
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {d.overdue.length > 0 && (
            <Section title={t("Overdue invoices")} count={d.overdue.length} action={<Link to="/invoices?status=overdue">{t("Invoices")}</Link>}>
              <ul className={styles.rows}>
                {d.overdue.map((i) => (
                  <li key={i.id} className={styles.row}>
                    <span className={styles.main}><Link to={`/management/customers/${i.client_id}`}>{i.client}</Link><small><Link to={`/invoices/${i.id}`}>{t("Invoice {number}", { number: i.number })}</Link></small></span>
                    <span className={styles.side}>{formatMoneyCents(i.balance_due)}<small className={`${styles.quiet} ${styles.late}`}>{t.plural(i.days, { one: "{count} day late", other: "{count} days late" })}</small></span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {d.quotes.length > 0 && (
            <Section title={t("Quotes waiting for an answer")} count={d.quotes.length} action={<Link to="/quotes">{t("Quotes")}</Link>}>
              <ul className={styles.rows}>
                {d.quotes.map((x) => (
                  <li key={x.id} className={styles.row}>
                    <span className={styles.main}><Link to={`/management/customers/${x.client_id}`}>{x.client}</Link><small><Link to={`/quotes/${x.id}`}>#{x.number} {x.title}</Link></small></span>
                    <span className={styles.side}>{formatMoneyCents(x.total)}<small className={styles.quiet}>{x.status === "changes_requested" ? t("Wants changes") : t("sent {when}", { when: timeAgo(x.sent_at) })}</small></span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {d.requests.length > 0 && (
            <Section title={t("New requests")} count={d.requests.length} action={<Link to="/requests">{t("Requests")}</Link>}>
              <ul className={styles.rows}>
                {d.requests.map((r) => (
                  <li key={r.id} className={styles.row}>
                    <span className={styles.main}><Link to={`/management/customers/${r.client_id}`}>{r.client}</Link><small><Link to={`/requests/${r.id}`}>{r.title}</Link></small></span>
                    <span className={styles.side}><small className={styles.quiet}>{timeAgo(r.created_at)}</small></span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {(d.bills.length > 0 || d.drafts > 0) && (
            <Section title={t("Books")} action={<Link to="/erp">{t("Open the ERP")}</Link>}>
              <ul className={styles.rows}>
                {d.drafts > 0 && <li className={styles.row}><span className={styles.main}>{t.plural(d.drafts, { one: "{count} invoice waits to be checked and posted", other: "{count} invoices wait to be checked and posted" })}</span></li>}
                {d.bills.map((b) => (
                  <li key={b.id} className={styles.row}>
                    <span className={styles.main}>{t("Pay {who}", { who: b.vendor ?? t("a supplier") })}<small>{b.number}</small></span>
                    <span className={styles.side}>{formatMoneyCents(b.owed)}<small className={`${styles.quiet} ${b.due_on && b.due_on < d.today ? styles.late : ""}`}>{b.due_on && t("due {date}", { date: formatDate(b.due_on) })}</small></span>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      )}
    </Frame>
  );
}
