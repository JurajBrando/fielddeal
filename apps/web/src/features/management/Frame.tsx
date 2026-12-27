/** What Management's pages have in common: its tabs on a phone (the sidebar has them otherwise), and small parts. */
import type { ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { MANAGEMENT_NAV } from "@/components/shell/nav";
import { t } from "@/lib/i18n";
import { APP_NAMES, type AppName } from "./data";
import styles from "./management.module.css";

export function Frame({ children }: { children: ReactNode }) {
  return (
    <div className={`page ${styles.frame}`}>
      <nav className={styles.tabs} aria-label={t("Management")}>
        {MANAGEMENT_NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.to === "/management"}>{t(n.label)}</NavLink>)}
      </nav>
      {children}
    </div>
  );
}

export const AppTag = ({ app }: { app: AppName }) => <span className={styles.app}>{t(APP_NAMES[app])}</span>;
