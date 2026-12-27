/** @odoo-module **/
import { registry } from "@web/core/registry";
import { session } from "@web/session";

/** The tab says this version's name where Odoo would say its own. */
registry.category("services").add("suite_title", {
    dependencies: ["title"],
    start(env, { title }) {
        title.setParts({ suite: session.suite?.name });
    },
});
