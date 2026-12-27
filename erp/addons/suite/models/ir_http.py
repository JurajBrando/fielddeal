from odoo import models

from ..brand import BRAND, fsm_url


class IrHttp(models.AbstractModel):
    _inherit = "ir.http"

    def session_info(self):
        info = super().session_info()
        info["suite"] = {"name": BRAND["name"], "fsm_url": fsm_url(), "management": self.env.user.has_group("base.group_system"), "b2b": bool(BRAND.get("b2b")) and self.env.user.has_group("base.group_system"), "source_url": BRAND.get("source_url"), "support_url": BRAND.get("support_url")}
        return info
