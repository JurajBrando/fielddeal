{
    "name": "Suite: shared records",
    "version": "19.0.1.0.0",
    "summary": "One set of customers, prices, orders, jobs, invoices, payments, stock and hours with the field-service app, when both are in one database.",
    "author": "HeroFactory",
    "license": "AGPL-3",
    "depends": ["suite", "sale_management", "sale_stock", "purchase_stock", "crm", "project", "sale_project", "stock", "hr_attendance", "hr_hourly_cost"],
    "data": ["security/ir.model.access.csv", "views/shared.xml"],
    "installable": True,
}
