/**
 * One FieldDeal instance as Railway Infrastructure as Code: the same five services the Railway
 * template creates for each business (deploy/README.md explains the template), and the same as
 * docker-compose.yml locally. Use it to stand up an instance from this repo, then turn that project
 * into the template. From this folder:
 *
 *   npm install
 *   railway link              # an empty Railway project
 *   railway config plan       # preview
 *   railway config apply      # create or update the services
 *
 * The two secrets are kept with preserve(): set them once in the dashboard (deploy/README.md lists
 * them); in the template they're generated with ${{secret(...)}}.
 *
 * Only crewtavo is public. It forwards /auth/v1, /rest/v1 and /storage/v1 to the others over the
 * private network (apps/api/src/lib/stack.ts).
 */
import { defineRailway, github, group, image, preserve, project, service, volume } from "railway/iac";

// The public repository the template builds from; change it to deploy your own fork.
const REPO = "JurajBrando/fielddeal";

export default defineRailway(() => {
  const dbData = volume("db-data");
  const storageData = volume("storage-data");
  const erpFiles = volume("erp-files");
  const finderData = volume("finder-data");

  // Supabase's Postgres with the roles the other services sign in as (deploy/postgres).
  const db = service("db", {
    source: github(REPO, { branch: "main" }),
    rootDirectory: "deploy/postgres",
    build: { builder: "DOCKERFILE", dockerfilePath: "Dockerfile", watchPatterns: ["deploy/postgres/**"] },
    volumeMounts: { "/var/lib/postgresql/data": dbData },
    env: {
      POSTGRES_PASSWORD: preserve(),
      POSTGRES_HOST: "/var/run/postgresql",
      POSTGRES_PORT: "5432",
      PGPORT: "5432",
      POSTGRES_DB: "postgres",
    },
  });
  // Railway resolves ${{service.VARIABLE}} inside any value, so connection strings can combine them.
  const dbHost = "${{db.RAILWAY_PRIVATE_DOMAIN}}";
  const dbPassword = "${{db.POSTGRES_PASSWORD}}";

  const app = service("crewtavo", {
    source: github(REPO, { branch: "main" }),
    build: { builder: "DOCKERFILE", dockerfilePath: "Dockerfile", watchPatterns: ["apps/**", "packages/**", "supabase/migrations/**", "scripts/**", "Dockerfile", "package-lock.json"] },
    healthcheck: "/api/health",
    // A new instance waits for its database and services, then sets up the schema.
    healthcheckTimeout: 600,
    // Public networking: generate a *.up.railway.app domain for this service (port 8080) in the dashboard.
    env: {
      PORT: "8080",
      // The address people use. Settings → Web address changes it (and redeploys auth) for the owner.
      APP_URL: "https://${{RAILWAY_PUBLIC_DOMAIN}}",
      JWT_SECRET: preserve(),
      SUPABASE_DB_URL: `postgres://postgres:${dbPassword}@${dbHost}:5432/postgres`,
      SUPABASE_AUTH_URL: "http://${{auth.RAILWAY_PRIVATE_DOMAIN}}:9999",
      SUPABASE_REST_URL: "http://${{rest.RAILWAY_PRIVATE_DOMAIN}}:3000",
      SUPABASE_STORAGE_URL: "http://${{storage.RAILWAY_PRIVATE_DOMAIN}}:5000",
      // When an update takes over, Railway tells the old version to stop and, by default, kills it
      // that instant, mid-request and mid-task. This gives it 30 seconds; it stops as soon as its
      // requests and background tasks have finished (shutdown in apps/api/src/server.ts).
      RAILWAY_DEPLOYMENT_DRAINING_SECONDS: "30",
      // The switch to the ERP below. Give erp its own domain and this follows it.
      ERP_URL: "https://${{erp.RAILWAY_PUBLIC_DOMAIN}}",
      SUITE_SECRET: preserve(),
      // And to the B2B tools.
      B2B_URL: "https://${{agentsdr.RAILWAY_PUBLIC_DOMAIN}}",
      B2B_DB_PASSWORD: preserve(),
      // Its tables are in this database, in a schema of its own that this server makes (scripts/suite-db.mjs): both have the same records.
      ERP_SHARED_DB: "1",
      ERP_DB_PASSWORD: preserve(),
      // Optional features (email, texting, payments, maps...): add their variables here.
    },
  });
  const publicUrl = "${{crewtavo.APP_URL}}";
  const jwtSecret = "${{crewtavo.JWT_SECRET}}";

  const auth = service("auth", {
    source: image("public.ecr.aws/supabase/gotrue:v2.197.0"),
    env: {
      GOTRUE_API_HOST: "::",
      GOTRUE_API_PORT: "9999",
      API_EXTERNAL_URL: `${publicUrl}/auth/v1`,
      GOTRUE_DB_DRIVER: "postgres",
      GOTRUE_DB_DATABASE_URL: `postgres://supabase_auth_admin:${dbPassword}@${dbHost}:5432/postgres`,
      GOTRUE_SITE_URL: publicUrl,
      GOTRUE_URI_ALLOW_LIST: `${publicUrl}/**`,
      GOTRUE_DISABLE_SIGNUP: "true",
      GOTRUE_EXTERNAL_EMAIL_ENABLED: "true",
      GOTRUE_MAILER_AUTOCONFIRM: "true",
      GOTRUE_MAILER_OTP_EXP: "86400",
      // The code behind a link's token: as long as Auth allows. Nobody types it (FieldDeal's own
      // sign-in codes are its own), and the gateway only redeems tokens the server signed.
      GOTRUE_MAILER_OTP_LENGTH: "10",
      GOTRUE_EXTERNAL_PHONE_ENABLED: "false",
      GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED: "false",
      // As FieldDeal asks for (POST /api/account/password); Auth's own default is 6.
      GOTRUE_PASSWORD_MIN_LENGTH: "8",
      GOTRUE_JWT_SECRET: jwtSecret,
      GOTRUE_JWT_EXP: "3600",
      GOTRUE_JWT_AUD: "authenticated",
      GOTRUE_JWT_ADMIN_ROLES: "service_role",
      GOTRUE_JWT_DEFAULT_GROUP_NAME: "authenticated",
      GOTRUE_OAUTH_SERVER_ENABLED: "true",
      GOTRUE_OAUTH_SERVER_AUTHORIZATION_PATH: "/oauth/consent",
      GOTRUE_OAUTH_SERVER_ALLOW_DYNAMIC_REGISTRATION: "true",
    },
  });

  const rest = service("rest", {
    source: image("public.ecr.aws/supabase/postgrest:v16.4"),
    env: {
      PGRST_DB_URI: `postgres://authenticator:${dbPassword}@${dbHost}:5432/postgres`,
      PGRST_DB_SCHEMAS: "public,graphql_public",
      PGRST_DB_EXTRA_SEARCH_PATH: "public,extensions",
      PGRST_DB_MAX_ROWS: "1000",
      PGRST_DB_ANON_ROLE: "anon",
      PGRST_DB_USE_LEGACY_GUCS: "false",
      PGRST_JWT_SECRET: jwtSecret,
      PGRST_APP_SETTINGS_JWT_EXP: "3600",
      PGRST_SERVER_HOST: "*",
      // Two worker threads. PostgREST otherwise starts one for every CPU the machine has, and on
      // Railway's hosts that's about 400 MB of memory for nothing (about 45 MB with two).
      GHCRTS: "-N2",
    },
  });

  // Photos and files live on the storage-data volume. A Railway bucket is the opt-in alternative: a
  // tenth of the price per GB and no size to outgrow, but Railway's Limited Trial has no buckets and
  // Railway backs up volumes (on Pro), not buckets, so the template keeps the volume. An owner moves
  // an instance's files into a bucket from Settings → Hosting → Files storage
  // (apps/api/src/services/storageBucket.ts), which copies them and switches storage over, keeping
  // the volume for moving back. For a new instance that should start on a bucket (a paid plan, with
  // nothing on the volume yet), add `bucket` and `ref` to the import above, then:
  //
  //   const files = bucket("files", { region: "iad" }); // sjc, iad, ams or sin: near the services
  //
  // in storage's env below:
  //
  //   STORAGE_BACKEND: "s3",
  //   STORAGE_S3_BUCKET: ref(files, "BUCKET"), // the bucket's own S3 name, not "files"
  //   STORAGE_S3_ENDPOINT: ref(files, "ENDPOINT"),
  //   STORAGE_S3_REGION: ref(files, "REGION"),
  //   AWS_ACCESS_KEY_ID: ref(files, "ACCESS_KEY_ID"),
  //   AWS_SECRET_ACCESS_KEY: ref(files, "SECRET_ACCESS_KEY"),
  //   TUS_ALLOW_S3_TAGS: "false",
  //   STORAGE_S3_REQUEST_CHECKSUM_CALCULATION: "WHEN_REQUIRED",
  //   STORAGE_S3_RESPONSE_CHECKSUM_VALIDATION: "WHEN_REQUIRED",
  //
  // and `files` in the "Supabase services" group at the end. Keep the volume mount,
  // FILE_STORAGE_BACKEND_PATH and GLOBAL_S3_BUCKET: going back to the volume needs them, with
  // STORAGE_BACKEND set to "file" and STORAGE_S3_BUCKET to "crewtavo" (the volume's folder; left
  // on the bucket's name, storage looks for every file in the wrong place).
  const storage = service("storage", {
    source: image("public.ecr.aws/supabase/storage-api:v1.82.1"),
    volumeMounts: { "/var/lib/storage": storageData },
    env: {
      // Railway gives every service a PORT, and Storage listens on it; keep it where crewtavo looks.
      PORT: "5000",
      AUTH_JWT_SECRET: jwtSecret,
      DATABASE_URL: `postgres://supabase_storage_admin:${dbPassword}@${dbHost}:5432/postgres`,
      POSTGREST_URL: "http://${{rest.RAILWAY_PRIVATE_DOMAIN}}:3000",
      STORAGE_BACKEND: "file",
      FILE_STORAGE_BACKEND_PATH: "/var/lib/storage",
      // 200 MB per file: plan sets run big (apps/web/src/features/plans/plans.ts).
      FILE_SIZE_LIMIT: "209715200",
      // A resumable upload (apps/web/src/lib/resumable.ts) can carry on for a day rather than
      // Storage's default hour, for crews on patchy signal.
      TUS_URL_EXPIRY_MS: "86400000",
      TENANT_ID: "crewtavo",
      REGION: "local",
      GLOBAL_S3_BUCKET: "crewtavo",
      REQUEST_ALLOW_X_FORWARDED_PATH: "true",
      ENABLE_IMAGE_TRANSFORMATION: "false",
      // FieldDeal doesn't use Storage's S3 address; the gateway turns it away too.
      S3_PROTOCOL_ENABLED: "false",
      SERVER_HOST: "::",
    },
  });

  // The ERP (erp/): Odoo Community with this version's add-ons, in the app's own database.
  const erp = service("erp", {
    source: github(REPO, { branch: "main" }),
    rootDirectory: "erp",
    build: { builder: "DOCKERFILE", dockerfilePath: "Dockerfile", watchPatterns: ["erp/**"] },
    volumeMounts: { "/var/lib/odoo": erpFiles },
    healthcheck: "/web/health",
    // The first start sets up the books and every app, several minutes long, before it answers.
    healthcheckTimeout: 3600,
    // Public networking: generate a *.up.railway.app domain for this service (port 8069) in the dashboard.
    env: {
      PORT: "8069",
      // The volume belongs to root: start.sh hands it to Odoo's user, then runs as that user.
      RAILWAY_RUN_UID: "0",
      HOST: "${{db.RAILWAY_PRIVATE_DOMAIN}}",
      USER: "erp",
      PASSWORD: "${{crewtavo.ERP_DB_PASSWORD}}",
      ERP_DB: "postgres",
      ERP_SHARED_DB: "1",
      COMPANY_NAME: preserve(),
      ADMIN_EMAIL: preserve(),
      ADMIN_PASSWORD: preserve(),
      FSM_URL: "${{crewtavo.APP_URL}}",
      SUITE_SECRET: "${{crewtavo.SUITE_SECRET}}",
    },
  });

  // B2B (b2b/): AgentSDR in the app's own database, and the lead finder behind its "Find people" page.
  const finder = service("finder", {
    source: github(REPO, { branch: "main" }),
    rootDirectory: "b2b/finder",
    build: { builder: "DOCKERFILE", dockerfilePath: "Dockerfile", watchPatterns: ["b2b/finder/**"] },
    volumeMounts: { "/data": finderData },
    healthcheck: "/health",
    // Private: only agentsdr reaches it, over the private network. Don't give it a domain.
    env: {
      PORT: "8070",
      // The volume belongs to root: start.sh hands it over, then runs as an ordinary user.
      RAILWAY_RUN_UID: "0",
      SUITE_SECRET: "${{crewtavo.SUITE_SECRET}}",
      TZ_NAME: "Europe/Bratislava",
    },
  });
  const agentsdr = service("agentsdr", {
    source: github(REPO, { branch: "main" }),
    rootDirectory: "b2b/agentsdr",
    build: { builder: "DOCKERFILE", dockerfilePath: "Dockerfile", watchPatterns: ["b2b/agentsdr/**"] },
    // On a first deploy it waits for the app to set up the database.
    healthcheckTimeout: 1500,
    // Public networking: generate a *.up.railway.app domain for this service (port 3000) in the dashboard.
    env: {
      PORT: "3000",
      APP_URL: "https://${{agentsdr.RAILWAY_PUBLIC_DOMAIN}}",
      DATABASE_URL: "postgres://agentsdr:${{crewtavo.B2B_DB_PASSWORD}}@${{db.RAILWAY_PRIVATE_DOMAIN}}:5432/postgres",
      SUITE_SHARED_DB: "1",
      DATABASE_SSL: "disable",
      BETTER_AUTH_SECRET: preserve(),
      INTEGRATION_CREDENTIALS_KEY: preserve(),
      UNSUBSCRIBE_SECRET: preserve(),
      COMPANY_NAME: "${{erp.COMPANY_NAME}}",
      FSM_URL: "${{crewtavo.APP_URL}}",
      SUITE_SECRET: "${{crewtavo.SUITE_SECRET}}",
      FINDER_URL: "http://${{finder.RAILWAY_PRIVATE_DOMAIN}}:8070",
      EXPLEE_URL: "https://explee.com/?utm_source=Juraj+Brandobur&utm_medium=affiliate&utm_campaign=Explee&ref=brandojuraj36",
      TZ_NAME: "Europe/Bratislava",
      PARTNER_NAME: "HeroFactory",
      DEFAULT_PHONE_COUNTRY: "SK",
      // Optional: an AI agent on WhatsApp calls (GEMINI_API_KEY), and invitation and password emails (RESEND_API_KEY with AUTH_EMAIL_FROM).
    },
  });
  return project("crewtavo", {
    resources: [...group("Supabase services", [db, auth, rest, storage, dbData, storageData]), ...group("B2B", [agentsdr, finder, finderData]), ...group("ERP", [erp, erpFiles]), app],
  });
});
