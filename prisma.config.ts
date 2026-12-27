import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // CLI получает URL только от проверенной команды database-migrate.
  datasource: { url: process.env.BARAN_MIGRATION_URL || "" }
});
