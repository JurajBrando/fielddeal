/** @odoo-module **/
import { Component } from "@odoo/owl";
import { _t } from "@web/core/l10n/translation";
import { registry } from "@web/core/registry";
import { session } from "@web/session";

/** Between this ERP, the field-service app and its Management; the app shows the same switch back. */
class SuiteSwitch extends Component {
    static template = "suite.Switch";
    static props = {};
    url = session.suite.fsm_url;
    management = session.suite.management && `${session.suite.fsm_url}/management`;
    b2b = session.suite.b2b && `${session.suite.fsm_url}/b2b`;
}
if (session.suite?.fsm_url) registry.category("systray").add("suite.switch", { Component: SuiteSwitch }, { sequence: 1000 });

/** Help and account links go to whoever runs this version, not to Odoo's makers. */
const menu = registry.category("user_menuitems");
for (const item of ["documentation", "support", "odoo_account"]) if (menu.contains(item)) menu.remove(item);
const link = (id, description, url, sequence) => url && menu.add(id, () => ({ type: "item", id, description, href: url, callback: () => window.open(url, "_blank", "noopener"), sequence }));
link("suite_support", _t("Support"), session.suite?.support_url, 10);
link("suite_source", _t("Source code"), session.suite?.source_url, 11);
