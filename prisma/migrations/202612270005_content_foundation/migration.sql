-- Добавление контента без изменения существующих данных.
BEGIN;
CREATE TYPE "PublicationType" AS ENUM ('EVENT', 'PROMOTION', 'NEWS');
CREATE TYPE "PublicationStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');
CREATE TYPE "PublicationLocale" AS ENUM ('RU', 'EN');

ALTER TABLE "AdminAuditEvent" ADD COLUMN "objectType" VARCHAR(32), ADD COLUMN "objectId" UUID;

CREATE TABLE "Publication" (
    "id" UUID NOT NULL,
    "type" "PublicationType" NOT NULL,
    "status" "PublicationStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMPTZ(3),
    "visibleFrom" TIMESTAMPTZ(3),
    "visibleUntil" TIMESTAMPTZ(3),
    "eventStartsAt" TIMESTAMPTZ(3),
    "imagePath" VARCHAR(256),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "Publication_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "publication_version_positive" CHECK ("version" > 0),
    CONSTRAINT "publication_period_valid" CHECK (
      ("visibleFrom" IS NULL OR "visibleUntil" IS NULL OR "visibleFrom" < "visibleUntil")
      AND ("publishedAt" IS NULL OR "visibleUntil" IS NULL OR "publishedAt" < "visibleUntil")
    ),
    CONSTRAINT "publication_event_valid" CHECK (
      ("type" = 'EVENT' OR "eventStartsAt" IS NULL)
      AND ("eventStartsAt" IS NULL OR "publishedAt" IS NULL OR "publishedAt" <= "eventStartsAt")
      AND ("eventStartsAt" IS NULL OR "visibleFrom" IS NULL OR "visibleFrom" <= "eventStartsAt")
    ),
    CONSTRAINT "publication_published_valid" CHECK (
      "status" <> 'PUBLISHED' OR ("publishedAt" IS NOT NULL AND ("type" <> 'EVENT' OR "eventStartsAt" IS NOT NULL))
    )
);
CREATE UNIQUE INDEX "Publication_id_type_key" ON "Publication"("id", "type");
CREATE INDEX "Publication_type_status_publishedAt_idx" ON "Publication"("type", "status", "publishedAt");
CREATE INDEX "Publication_type_status_eventStartsAt_idx" ON "Publication"("type", "status", "eventStartsAt");
CREATE INDEX "Publication_status_visibleUntil_idx" ON "Publication"("status", "visibleUntil");

CREATE TABLE "PublicationTranslation" (
    "id" UUID NOT NULL,
    "publicationId" UUID NOT NULL,
    "type" "PublicationType" NOT NULL,
    "locale" "PublicationLocale" NOT NULL,
    "title" VARCHAR(150) NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "slug" VARCHAR(120),
    CONSTRAINT "PublicationTranslation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "publication_translation_slug_valid" CHECK ("slug" IS NULL OR "slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    CONSTRAINT "publication_translation_description_length" CHECK (char_length("description") <= 5000),
    CONSTRAINT "PublicationTranslation_publicationId_type_fkey" FOREIGN KEY ("publicationId", "type") REFERENCES "Publication"("id", "type") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "PublicationTranslation_publicationId_locale_key" ON "PublicationTranslation"("publicationId", "locale");
CREATE UNIQUE INDEX "PublicationTranslation_type_locale_slug_key" ON "PublicationTranslation"("type", "locale", "slug");
COMMIT;
