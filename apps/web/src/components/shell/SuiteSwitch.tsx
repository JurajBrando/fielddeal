/**
 * Between this app, Management (features/management, over all three), the ERP and the B2B tools beside it (when the server has them, apps/api/src/services/erp.ts), at the top of every screen. The others show the same switch back, and link
 * to each other through /erp and /b2b here (SuiteOpen), which sign the person in. With none, nothing shows.
 */
import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { api } from "@/lib/api";
import { t } from "@/lib/i18n";
import { useSession } from "@/lib/session";
import styles from "./SuiteSwitch.module.css";

type Beside = "erp" | "b2b";
const useOpen = (which: Beside) => useMutation({ mutationFn: () => api.post<{ url: string }>(`/${which}/open`, {}), onSuccess: ({ url }) => window.location.assign(url) });

/** Management is for owners and admins of a business with the ERP or B2B beside this app. */
export const managesHere = (session: { role: string; erp: boolean; b2b: boolean }) => (session.erp || session.b2b) && (session.role === "owner" || session.role === "admin");

export function SuiteSwitch({ erp, b2b, management }: { erp: boolean; b2b: boolean; management: boolean }) {
  const managing = useLocation().pathname.startsWith("/management");
  if (!erp && !b2b) return null;
  return (
    <nav className={styles.switch} aria-label={t("Switch between apps")}>
      {management && <Link to="/management" className={managing ? styles.on : undefined} aria-current={managing || undefined}>{t("Management")}</Link>}
      <Link to="/" className={managing ? undefined : styles.on} aria-current={!managing || undefined}>{t("Field service")}</Link>
      {erp && <Over which="erp" name="ERP" />}
      {b2b && <Over which="b2b" name="B2B" />}
    </nav>
  );
}

function Over({ which, name }: { which: Beside; name: string }) {
  const open = useOpen(which);
  return <button type="button" disabled={open.isPending} aria-busy={open.isPending || undefined} onClick={() => open.mutate()}>{name}</button>;
}

/** /erp and /b2b: straight on to that app, signed in. Home when this person or server doesn't have it. */
export function SuiteOpen() {
  const which: Beside = useLocation().pathname === "/erp" ? "erp" : "b2b";
  const session = useSession();
  const { mutate, isError } = useOpen(which);
  const sent = useRef(false);
  const has = session[which];
  useEffect(() => {
    if (!has || sent.current) return;
    sent.current = true;
    mutate();
  }, [has, mutate]);
  return !has || isError ? <Navigate to="/" replace /> : <p role="status" style={{ padding: 24 }}>{t("Opening…")}</p>;
}
