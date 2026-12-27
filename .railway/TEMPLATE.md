# FieldDeal: the one-click template

Railway → **Templates → New Template**. One service for each heading, named exactly like it, since they refer to each other
by name. Paste the variables into **Variables → Raw Editor**. Made by `whitelabel/template.mjs` from `railway.ts`.

Every password is made anew for each deployment. The person deploying fills in nothing: the business's name comes from
the first sign-up in FieldDeal, and the ERP opens from there.

## db

- **GitHub repo:** https://github.com/JurajBrando/fielddeal, **Root Directory** `deploy/postgres`
- **Volume:** `/var/lib/postgresql/data`

```
POSTGRES_PASSWORD=${{secret(32, "abcdef0123456789")}}
POSTGRES_HOST=/var/run/postgresql
POSTGRES_PORT=5432
PGPORT=5432
POSTGRES_DB=postgres
```

## fielddeal

- **GitHub repo:** https://github.com/JurajBrando/fielddeal
- **Public networking (HTTP):** port 8080
- **Healthcheck path:** `/api/health`

```
PORT=8080
APP_URL=https://${{RAILWAY_PUBLIC_DOMAIN}}
JWT_SECRET=${{secret(64, "abcdef0123456789")}}
SUPABASE_DB_URL=postgres://postgres:${{db.POSTGRES_PASSWORD}}@${{db.RAILWAY_PRIVATE_DOMAIN}}:5432/postgres
SUPABASE_AUTH_URL=http://${{auth.RAILWAY_PRIVATE_DOMAIN}}:9999
SUPABASE_REST_URL=http://${{rest.RAILWAY_PRIVATE_DOMAIN}}:3000
SUPABASE_STORAGE_URL=http://${{storage.RAILWAY_PRIVATE_DOMAIN}}:5000
RAILWAY_DEPLOYMENT_DRAINING_SECONDS=30
ERP_URL=https://${{erp.RAILWAY_PUBLIC_DOMAIN}}
SUITE_SECRET=${{secret(64, "abcdef0123456789")}}
B2B_URL=https://${{b2b.RAILWAY_PUBLIC_DOMAIN}}
B2B_DB_PASSWORD=${{secret(64, "abcdef0123456789")}}
ERP_SHARED_DB=1
ERP_DB_PASSWORD=${{secret(64, "abcdef0123456789")}}
RAILWAY_HEALTHCHECK_TIMEOUT_SEC=600
```

## auth

- **Docker image:** `public.ecr.aws/supabase/gotrue:v2.197.0`

```
GOTRUE_API_HOST=::
GOTRUE_API_PORT=9999
API_EXTERNAL_URL=${{fielddeal.APP_URL}}/auth/v1
GOTRUE_DB_DRIVER=postgres
GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:${{db.POSTGRES_PASSWORD}}@${{db.RAILWAY_PRIVATE_DOMAIN}}:5432/postgres
GOTRUE_SITE_URL=${{fielddeal.APP_URL}}
GOTRUE_URI_ALLOW_LIST=${{fielddeal.APP_URL}}/**
GOTRUE_DISABLE_SIGNUP=true
GOTRUE_EXTERNAL_EMAIL_ENABLED=true
GOTRUE_MAILER_AUTOCONFIRM=true
GOTRUE_MAILER_OTP_EXP=86400
GOTRUE_MAILER_OTP_LENGTH=10
GOTRUE_EXTERNAL_PHONE_ENABLED=false
GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED=false
GOTRUE_PASSWORD_MIN_LENGTH=8
GOTRUE_JWT_SECRET=${{fielddeal.JWT_SECRET}}
GOTRUE_JWT_EXP=3600
GOTRUE_JWT_AUD=authenticated
GOTRUE_JWT_ADMIN_ROLES=service_role
GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated
GOTRUE_OAUTH_SERVER_ENABLED=true
GOTRUE_OAUTH_SERVER_AUTHORIZATION_PATH=/oauth/consent
GOTRUE_OAUTH_SERVER_ALLOW_DYNAMIC_REGISTRATION=true
```

## rest

- **Docker image:** `public.ecr.aws/supabase/postgrest:v16.4`

```
PGRST_DB_URI=postgres://authenticator:${{db.POSTGRES_PASSWORD}}@${{db.RAILWAY_PRIVATE_DOMAIN}}:5432/postgres
PGRST_DB_SCHEMAS=public,graphql_public
PGRST_DB_EXTRA_SEARCH_PATH=public,extensions
PGRST_DB_MAX_ROWS=1000
PGRST_DB_ANON_ROLE=anon
PGRST_DB_USE_LEGACY_GUCS=false
PGRST_JWT_SECRET=${{fielddeal.JWT_SECRET}}
PGRST_APP_SETTINGS_JWT_EXP=3600
PGRST_SERVER_HOST=*
GHCRTS=-N2
```

## storage

- **Docker image:** `public.ecr.aws/supabase/storage-api:v1.82.1`
- **Volume:** `/var/lib/storage`

```
PORT=5000
AUTH_JWT_SECRET=${{fielddeal.JWT_SECRET}}
DATABASE_URL=postgres://supabase_storage_admin:${{db.POSTGRES_PASSWORD}}@${{db.RAILWAY_PRIVATE_DOMAIN}}:5432/postgres
POSTGREST_URL=http://${{rest.RAILWAY_PRIVATE_DOMAIN}}:3000
STORAGE_BACKEND=file
FILE_STORAGE_BACKEND_PATH=/var/lib/storage
FILE_SIZE_LIMIT=209715200
TUS_URL_EXPIRY_MS=86400000
TENANT_ID=fielddeal
REGION=local
GLOBAL_S3_BUCKET=fielddeal
REQUEST_ALLOW_X_FORWARDED_PATH=true
ENABLE_IMAGE_TRANSFORMATION=false
S3_PROTOCOL_ENABLED=false
SERVER_HOST=::
```

## erp

- **GitHub repo:** https://github.com/JurajBrando/fielddeal, **Root Directory** `erp`
- **Volume:** `/var/lib/odoo`
- **Public networking (HTTP):** port 8069
- **Healthcheck path:** `/web/health`

```
PORT=8069
RAILWAY_RUN_UID=0
HOST=${{db.RAILWAY_PRIVATE_DOMAIN}}
USER=erp
PASSWORD=${{fielddeal.ERP_DB_PASSWORD}}
ERP_DB=postgres
ERP_SHARED_DB=1
ADMIN_EMAIL=admin@erp.local
ADMIN_PASSWORD=${{secret(24, "abcdef0123456789")}}
FSM_URL=${{fielddeal.APP_URL}}
SUITE_SECRET=${{fielddeal.SUITE_SECRET}}
RAILWAY_HEALTHCHECK_TIMEOUT_SEC=3600
```

## finder

- **GitHub repo:** https://github.com/JurajBrando/fielddeal, **Root Directory** `b2b/finder`
- **Volume:** `/data`
- **Healthcheck path:** `/health`

```
PORT=8070
RAILWAY_RUN_UID=0
SUITE_SECRET=${{fielddeal.SUITE_SECRET}}
TZ_NAME=Europe/Bratislava
```

## b2b

- **GitHub repo:** https://github.com/JurajBrando/fielddeal, **Root Directory** `b2b/agentsdr`
- **Public networking (HTTP):** port 3000

```
PORT=3000
APP_URL=https://${{b2b.RAILWAY_PUBLIC_DOMAIN}}
DATABASE_URL=postgres://agentsdr:${{fielddeal.B2B_DB_PASSWORD}}@${{db.RAILWAY_PRIVATE_DOMAIN}}:5432/postgres
SUITE_SHARED_DB=1
DATABASE_SSL=disable
BETTER_AUTH_SECRET=${{secret(64, "abcdef0123456789")}}
INTEGRATION_CREDENTIALS_KEY=${{secret(64, "abcdef0123456789")}}
UNSUBSCRIBE_SECRET=${{secret(64, "abcdef0123456789")}}
FSM_URL=${{fielddeal.APP_URL}}
SUITE_SECRET=${{fielddeal.SUITE_SECRET}}
FINDER_URL=http://${{finder.RAILWAY_PRIVATE_DOMAIN}}:8070
EXPLEE_URL=https://explee.com/?utm_source=Juraj+Brandobur&utm_medium=affiliate&utm_campaign=Explee&ref=brandojuraj36
TZ_NAME=Europe/Bratislava
PARTNER_NAME=HeroFactory
DEFAULT_PHONE_COUNTRY=SK
RAILWAY_HEALTHCHECK_TIMEOUT_SEC=1500
```
