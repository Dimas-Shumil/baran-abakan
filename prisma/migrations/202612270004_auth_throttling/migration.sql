CREATE TABLE "AdminLoginThrottle" (
    "key" VARCHAR(64) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "AdminLoginThrottle_pkey" PRIMARY KEY ("key"),
    CONSTRAINT "AdminLoginThrottle_count_check" CHECK ("count" BETWEEN 0 AND 60)
);
CREATE INDEX "AdminLoginThrottle_expiresAt_idx" ON "AdminLoginThrottle"("expiresAt");
