const env = process.env;

export const config = {
  port: Number(env.PORT || 3000),
  siteUrl: (env.SITE_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/+$/, ""),
  databaseUrl: env.DATABASE_URL || "file:data/news.db",
  databaseToken: env.DATABASE_AUTH_TOKEN || undefined,
  adminEmail: (env.ADMIN_EMAIL || "").trim().toLowerCase(),
  geminiKey: env.GEMINI_API_KEY || "",
  geminiBase: env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta",
  claudeKey: env.ANTHROPIC_API_KEY || "",
  claudeBase: env.ANTHROPIC_BASE_URL || "https://api.anthropic.com",
  googleClientId: env.GOOGLE_CLIENT_ID || "",
  googleClientSecret: env.GOOGLE_CLIENT_SECRET || "",
  smtpUrl: env.SMTP_URL || "",
  mailFrom: env.MAIL_FROM || "",
  cronSecret: env.CRON_SECRET || "",
  /** Set to 1 only behind a proxy that overwrites X-Forwarded-For. */
  trustProxy: env.TRUST_PROXY === "1",
};

export const isHttps = config.siteUrl.startsWith("https://");
