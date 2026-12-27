/** Management → Money: what may come in, what's being worked on, what's owed both ways, and the last six months. */
import { Link } from "react-router-dom";
import { PageHeader } from "@/components/ui/PageHeader";
import { Section } from "@/components/ui/Section";
import { Skeleton } from "@/components/ui/Skeleton";
import { Stat, StatStrip } from "@/components/ui/StatStrip";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { formatMoney, formatMoneyCents, monthName } from "@/lib/format";
import { t } from "@/lib/i18n";
import { useManagement, type Money } from "./data";
import { Frame } from "./Frame";
import styles from "./management.module.css";

export function MoneyPage() {
  const q = useManagement<Money>("management_money");
  const d = q.data;
  if (q.isError) return <Frame><ErrorState error={q.error} onRetry={() => q.refetch()} /></Frame>;
  if (!d) return <Frame><PageHeader title={t("Money")} /><Skeleton height={320} /></Frame>;
  const count = (n: number) => t.plural(n, { one: "{count} quote", other: "{count} quotes" });
  const top = Math.max(1, ...d.months.flatMap((m) => [m.invoiced, m.paid, m.costs].map(Number)));
  const left = d.work.reduce((n, j) => n + Math.max(0, j.value - j.invoiced), 0);
  const bar = (n: number, kind: string, name: string) => <i className={kind} style={{ height: `${(Math.max(0, n) / top) * 100}%` }} title={`${name}: ${formatMoneyCents(n)}`} />;
  return (
    <Frame>
      <PageHeader title={t("Money")} />
      <Section title={t("Pipeline")}>
        <StatStrip label={t("Pipeline")}>
          {d.b2b && <Stat label={t("Interested in B2B")} value={d.pipeline.leads} to="/b2b" />}
          <Stat label={t("Open requests")} value={d.pipeline.requests} to="/requests" />
          <Stat label={t("Drafts")} value={formatMoney(d.pipeline.drafts.total)} note={count(d.pipeline.drafts.count)} to="/quotes" />
          <Stat label={t("Waiting for an answer")} value={formatMoney(d.pipeline.sent.total)} note={count(d.pipeline.sent.count)} to="/quotes" />
          <Stat label={t("Accepted, no job yet")} value={formatMoney(d.pipeline.approved.total)} note={count(d.pipeline.approved.count)} to="/quotes" />
        </StatStrip>
      </Section>
      <Section title={t("Owed")}>
        <StatStrip label={t("Owed")}>
          <Stat label={t("Customers owe you")} value={formatMoney(d.owed.total)} to="/invoices" />
          <Stat label={t("Of that, late")} value={formatMoney(d.owed.late)} tone={Number(d.owed.late) > 0 ? "danger" : undefined} note={Number(d.owed.late30) > 0 ? t("{amount} over 30 days", { amount: formatMoney(d.owed.late30) }) : undefined} to="/invoices?status=overdue" />
          {d.erp && <Stat label={t("You owe suppliers")} value={formatMoney(d.bills.total)} note={Number(d.bills.late) > 0 ? t("{amount} late", { amount: formatMoney(d.bills.late) }) : undefined} to="/erp" />}
          <Stat label={t("Ordered, on its way")} value={formatMoney(d.orders)} />
          {d.erp && d.bank !== null && <Stat label={t("Bank and cash in the books")} value={formatMoney(d.bank)} to="/erp" />}
        </StatStrip>
      </Section>
      <Section title={t("Last six months")}>
        <div className={styles.key}><span><i className={styles.invoiced} />{t("Invoiced")}</span><span><i className={styles.paid} />{t("Paid to you")}</span><span><i className={styles.costs} />{t("Costs")}</span></div>
        <div className={styles.bars}>
          {d.months.map((m) => (
            <div key={m.month}>
              <div className={styles.pair}>{bar(Number(m.invoiced), styles.invoiced!, t("Invoiced"))}{bar(Number(m.paid), styles.paid!, t("Paid to you"))}{bar(Number(m.costs), styles.costs!, t("Costs"))}</div>
              <small className={styles.quiet}>{monthName(Number(m.month.slice(5, 7)), "short")}</small>
            </div>
          ))}
        </div>
        <p className={styles.quiet}>{t("With VAT. Costs are expenses and suppliers' bills; wages aren't in them.")}</p>
      </Section>
      <Section title={t("Work in progress")} count={d.work.length}>
        {!d.work.length ? <EmptyState inline title={t("No open jobs")} /> : (
          <>
            <p className={styles.quiet}>{t("{amount} still to invoice, without VAT. Costs include the crew's hours at their rate.", { amount: formatMoney(left) })}</p>
            <div className={styles.scroll}>
              <table className="table">
                <thead><tr><th>{t("Job")}</th><th className={styles.num}>{t("Worth")}</th><th className={styles.num}>{t("Invoiced")}</th><th className={styles.num}>{t("Costs so far")}</th><th className={styles.num}>{t("Left after costs")}</th></tr></thead>
                <tbody>
                  {d.work.map((j) => (
                    <tr key={j.id}>
                      <td className={styles.main}><Link to={`/jobs/${j.id}`}>#{j.number} {j.title}</Link><small>{j.client}</small></td>
                      <td className={styles.num}>{formatMoneyCents(j.value)}</td>
                      <td className={styles.num}>{formatMoneyCents(j.invoiced)}</td>
                      <td className={styles.num}>{formatMoneyCents(j.costs)}</td>
                      <td className={`${styles.num} ${j.value - j.costs < 0 ? styles.late : ""}`}>{formatMoneyCents(j.value - j.costs)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Section>
    </Frame>
  );
}
