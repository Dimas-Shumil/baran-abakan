BEGIN;
CREATE TYPE "EmployeeRole" AS ENUM ('OWNER', 'MANAGER', 'ADMIN');
CREATE TABLE "Employee" (
  "id" UUID NOT NULL,
  "username" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "passwordHash" TEXT NOT NULL,
  "role" "EmployeeRole" NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "authVersion" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "Employee_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "employee_username_format" CHECK ("username" ~ '^[a-z0-9][a-z0-9._-]{2,63}$'),
  CONSTRAINT "employee_auth_version_positive" CHECK ("authVersion" > 0)
);
CREATE UNIQUE INDEX "Employee_username_key" ON "Employee"("username");
CREATE TABLE "AdminSession" (
  "id" VARCHAR(64) NOT NULL,
  "data" JSONB NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "AdminSession_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "AdminSession_expiresAt_idx" ON "AdminSession"("expiresAt");
CREATE TABLE "AdminAuditEvent" (
  "id" UUID NOT NULL,
  "employeeId" UUID,
  "action" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminAuditEvent_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AdminAuditEvent_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "AdminAuditEvent_createdAt_idx" ON "AdminAuditEvent"("createdAt");
CREATE INDEX "AdminAuditEvent_employeeId_idx" ON "AdminAuditEvent"("employeeId");
COMMIT;
