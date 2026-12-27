{
    "name": "Suite",
    "version": "19.0.1.0.0",
    "summary": "The version's own brand, and the field-service app beside it: a switch between the two, sign-in across, and its clients and invoices.",
    "author": "HeroFactory",
    "license": "AGPL-3",
    "depends": ["web", "contacts", "account", "portal"],
    "data": ["security/ir.model.access.csv", "views/templates.xml", "views/account_move.xml"],
    "assets": {
        "web._assets_primary_variables": [("prepend", "suite/static/src/brand.scss")],
        "web.assets_backend": ["suite/static/src/switch.*", "suite/static/src/brand.js"],
        "web.assets_frontend": ["suite/static/src/login.scss"],
    },
    "post_init_hook": "post_init",
    "installable": True,
}
