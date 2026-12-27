from odoo import models


class PublisherWarranty(models.AbstractModel):
    _inherit = "publisher_warranty.contract"

    def update_notification(self, cron_mode=True):
        """Nothing about a business goes to Odoo's makers."""
        return True
