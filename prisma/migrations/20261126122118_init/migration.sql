-- CreateEnum
CREATE TYPE "TransportType" AS ENUM ('TRAIN', 'FLIGHT', 'BUS');

-- CreateEnum
CREATE TYPE "RequestStatus" AS ENUM ('ACTIVE', 'PAUSED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "AvailabilityStatus" AS ENUM ('AVAILABLE', 'PARTIAL', 'SOLD_OUT', 'NOT_OPENED', 'UNKNOWN', 'PROVIDER_UNAVAILABLE', 'PROVIDER_ERROR');

-- CreateEnum
CREATE TYPE "IntegrationType" AS ENUM ('OFFICIAL_API', 'PUBLIC_API', 'WEBSITE_API', 'BROWSER', 'NONE');

-- CreateEnum
CREATE TYPE "ProviderOperationalStatus" AS ENUM ('OPERATIONAL', 'DEGRADED', 'UNTESTED', 'UNSUPPORTED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "TripLeg" AS ENUM ('OUTBOUND', 'RETURN');

-- CreateEnum
CREATE TYPE "ExecutionStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED', 'SKIPPED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "WorkerTrigger" AS ENUM ('SCHEDULED', 'WORKFLOW_DISPATCH', 'CONTINUOUS', 'LOCAL_ONCE', 'DASHBOARD');

-- CreateEnum
CREATE TYPE "WorkerRunStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED', 'TIMED_OUT', 'INTERRUPTED', 'ABANDONED');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('AVAILABLE', 'PARTIAL', 'PROVIDER_ERROR', 'WORKER_HEALTH', 'TEST');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DataSource" AS ENUM ('LIVE', 'FIXTURE');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "role" TEXT NOT NULL DEFAULT 'ADMIN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "token" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "userId" TEXT NOT NULL,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "accounts" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "idToken" TEXT,
    "accessTokenExpiresAt" TIMESTAMP(3),
    "refreshTokenExpiresAt" TIMESTAMP(3),
    "scope" TEXT,
    "password" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verifications" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_limits" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL,
    "lastRequest" BIGINT NOT NULL,

    CONSTRAINT "rate_limits_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "monitoring_requests" (
    "id" UUID NOT NULL,
    "userId" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "transportType" "TransportType" NOT NULL,
    "origin" VARCHAR(64) NOT NULL,
    "destination" VARCHAR(64) NOT NULL,
    "departureDate" DATE NOT NULL,
    "returnDate" DATE,
    "adults" INTEGER NOT NULL,
    "children" INTEGER NOT NULL DEFAULT 0,
    "infants" INTEGER NOT NULL DEFAULT 0,
    "filters" JSONB NOT NULL DEFAULT '{}',
    "checkIntervalMinutes" INTEGER NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'ACTIVE',
    "notifyPartial" BOOLEAN NOT NULL DEFAULT false,
    "partialMinSeats" INTEGER NOT NULL DEFAULT 1,
    "notifyProviderErrors" BOOLEAN NOT NULL DEFAULT false,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "latestStatus" "AvailabilityStatus",
    "latestObservedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "monitoring_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "providers" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(64) NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "website" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "supportedTransportTypes" "TransportType"[],
    "integrationType" "IntegrationType" NOT NULL,
    "healthStatus" "ProviderOperationalStatus" NOT NULL DEFAULT 'UNTESTED',
    "verificationNotes" TEXT NOT NULL DEFAULT '',
    "isTestProvider" BOOLEAN NOT NULL DEFAULT false,
    "lastSuccessfulCheckAt" TIMESTAMP(3),
    "lastFailureAt" TIMESTAMP(3),
    "lastErrorCode" TEXT,
    "lastErrorMessage" TEXT,
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "circuitOpenUntil" TIMESTAMP(3),
    "circuitOpenCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "monitoring_providers" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "providerId" UUID NOT NULL,
    "leg" "TripLeg" NOT NULL DEFAULT 'OUTBOUND',
    "config" JSONB NOT NULL DEFAULT '{}',
    "nextCheckAt" TIMESTAMP(3) NOT NULL,
    "nextRetryAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "lastSuccessfulCheckAt" TIMESTAMP(3),
    "consecutiveFailures" INTEGER NOT NULL DEFAULT 0,
    "lockedBy" TEXT,
    "lockedUntil" TIMESTAMP(3),
    "lastStatus" "AvailabilityStatus",
    "lastReason" TEXT,
    "lastFingerprint" TEXT,
    "lastObservedAt" TIMESTAMP(3),
    "lastErrorCode" TEXT,
    "lastErrorMessage" TEXT,
    "lastSource" "DataSource",
    "availableSince" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "monitoring_providers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "search_executions" (
    "id" UUID NOT NULL,
    "executionId" TEXT NOT NULL,
    "runId" TEXT,
    "requestId" UUID NOT NULL,
    "providerId" UUID NOT NULL,
    "targetId" UUID NOT NULL,
    "status" "ExecutionStatus" NOT NULL DEFAULT 'RUNNING',
    "availabilityStatus" "AvailabilityStatus",
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "durationMs" INTEGER,
    "resultCount" INTEGER,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "source" "DataSource",

    CONSTRAINT "search_executions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "availability_snapshots" (
    "id" UUID NOT NULL,
    "requestId" UUID NOT NULL,
    "providerId" UUID NOT NULL,
    "targetId" UUID NOT NULL,
    "leg" "TripLeg" NOT NULL,
    "status" "AvailabilityStatus" NOT NULL,
    "reason" TEXT,
    "fingerprint" TEXT NOT NULL,
    "availableSeats" INTEGER,
    "requestedPassengers" INTEGER NOT NULL,
    "price" INTEGER,
    "currency" VARCHAR(3),
    "departureTime" TIMESTAMP(3),
    "bookingUrl" TEXT,
    "options" JSONB NOT NULL DEFAULT '[]',
    "source" "DataSource" NOT NULL,
    "executionId" TEXT,
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "availability_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" UUID NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "requestId" UUID,
    "providerId" UUID,
    "targetId" UUID,
    "snapshotId" UUID,
    "availabilityFingerprint" TEXT,
    "message" TEXT NOT NULL,
    "chatId" TEXT,
    "deliveryStatus" "DeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lockedUntil" TIMESTAMP(3),
    "possibleDuplicate" BOOLEAN NOT NULL DEFAULT false,
    "telegramMessageId" TEXT,
    "sentAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "source" "DataSource" NOT NULL DEFAULT 'LIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worker_runs" (
    "id" UUID NOT NULL,
    "runId" TEXT NOT NULL,
    "trigger" "WorkerTrigger" NOT NULL,
    "githubRunId" TEXT,
    "scheduledFor" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "heartbeatAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "status" "WorkerRunStatus" NOT NULL DEFAULT 'RUNNING',
    "processedRequests" INTEGER NOT NULL DEFAULT 0,
    "successfulChecks" INTEGER NOT NULL DEFAULT 0,
    "failedChecks" INTEGER NOT NULL DEFAULT 0,
    "skippedChecks" INTEGER NOT NULL DEFAULT 0,
    "notificationsSent" INTEGER NOT NULL DEFAULT 0,
    "durationMs" INTEGER,
    "delayMs" INTEGER,
    "errorMessage" TEXT,

    CONSTRAINT "worker_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_health" (
    "id" UUID NOT NULL,
    "providerId" UUID NOT NULL,
    "day" DATE NOT NULL,
    "successCount" INTEGER NOT NULL DEFAULT 0,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "timeoutCount" INTEGER NOT NULL DEFAULT 0,
    "blockedCount" INTEGER NOT NULL DEFAULT 0,
    "totalDurationMs" INTEGER NOT NULL DEFAULT 0,
    "lastErrorCode" TEXT,
    "lastErrorAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "provider_health_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_key" ON "sessions"("token");

-- CreateIndex
CREATE INDEX "sessions_userId_idx" ON "sessions"("userId");

-- CreateIndex
CREATE INDEX "accounts_userId_idx" ON "accounts"("userId");

-- CreateIndex
CREATE INDEX "verifications_identifier_idx" ON "verifications"("identifier");

-- CreateIndex
CREATE UNIQUE INDEX "rate_limits_key_key" ON "rate_limits"("key");

-- CreateIndex
CREATE INDEX "monitoring_requests_userId_status_idx" ON "monitoring_requests"("userId", "status");

-- CreateIndex
CREATE INDEX "monitoring_requests_status_expiresAt_idx" ON "monitoring_requests"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "providers_slug_key" ON "providers"("slug");

-- CreateIndex
CREATE INDEX "monitoring_providers_nextCheckAt_idx" ON "monitoring_providers"("nextCheckAt");

-- CreateIndex
CREATE INDEX "monitoring_providers_providerId_idx" ON "monitoring_providers"("providerId");

-- CreateIndex
CREATE UNIQUE INDEX "monitoring_providers_requestId_providerId_leg_key" ON "monitoring_providers"("requestId", "providerId", "leg");

-- CreateIndex
CREATE UNIQUE INDEX "search_executions_executionId_key" ON "search_executions"("executionId");

-- CreateIndex
CREATE INDEX "search_executions_requestId_startedAt_idx" ON "search_executions"("requestId", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "search_executions_providerId_startedAt_idx" ON "search_executions"("providerId", "startedAt" DESC);

-- CreateIndex
CREATE INDEX "search_executions_startedAt_idx" ON "search_executions"("startedAt");

-- CreateIndex
CREATE INDEX "search_executions_status_startedAt_idx" ON "search_executions"("status", "startedAt");

-- CreateIndex
CREATE INDEX "availability_snapshots_requestId_observedAt_idx" ON "availability_snapshots"("requestId", "observedAt" DESC);

-- CreateIndex
CREATE INDEX "availability_snapshots_targetId_observedAt_idx" ON "availability_snapshots"("targetId", "observedAt" DESC);

-- CreateIndex
CREATE INDEX "availability_snapshots_observedAt_idx" ON "availability_snapshots"("observedAt");

-- CreateIndex
CREATE UNIQUE INDEX "notifications_dedupeKey_key" ON "notifications"("dedupeKey");

-- CreateIndex
CREATE INDEX "notifications_deliveryStatus_nextAttemptAt_idx" ON "notifications"("deliveryStatus", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "notifications_requestId_createdAt_idx" ON "notifications"("requestId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "notifications_createdAt_idx" ON "notifications"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "worker_runs_runId_key" ON "worker_runs"("runId");

-- CreateIndex
CREATE INDEX "worker_runs_startedAt_idx" ON "worker_runs"("startedAt" DESC);

-- CreateIndex
CREATE INDEX "worker_runs_status_heartbeatAt_idx" ON "worker_runs"("status", "heartbeatAt");

-- CreateIndex
CREATE UNIQUE INDEX "provider_health_providerId_day_key" ON "provider_health"("providerId", "day");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitoring_requests" ADD CONSTRAINT "monitoring_requests_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitoring_providers" ADD CONSTRAINT "monitoring_providers_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "monitoring_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "monitoring_providers" ADD CONSTRAINT "monitoring_providers_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_executions" ADD CONSTRAINT "search_executions_runId_fkey" FOREIGN KEY ("runId") REFERENCES "worker_runs"("runId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_executions" ADD CONSTRAINT "search_executions_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "monitoring_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_executions" ADD CONSTRAINT "search_executions_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "search_executions" ADD CONSTRAINT "search_executions_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "monitoring_providers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "availability_snapshots" ADD CONSTRAINT "availability_snapshots_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "monitoring_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "availability_snapshots" ADD CONSTRAINT "availability_snapshots_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "availability_snapshots" ADD CONSTRAINT "availability_snapshots_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "monitoring_providers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "monitoring_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "providers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "monitoring_providers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "availability_snapshots"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_health" ADD CONSTRAINT "provider_health_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "providers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ───────────── Integrity rules Prisma cannot express ─────────────
ALTER TABLE "monitoring_requests"
  ADD CONSTRAINT "monitoring_requests_passengers_chk"
    CHECK ("adults" >= 1 AND "children" >= 0 AND "infants" >= 0 AND "infants" <= "adults" AND "adults" + "children" <= 9),
  ADD CONSTRAINT "monitoring_requests_route_chk" CHECK ("origin" <> "destination"),
  ADD CONSTRAINT "monitoring_requests_interval_chk" CHECK ("checkIntervalMinutes" BETWEEN 5 AND 1440),
  ADD CONSTRAINT "monitoring_requests_return_chk" CHECK ("returnDate" IS NULL OR "returnDate" >= "departureDate"),
  ADD CONSTRAINT "monitoring_requests_partial_chk" CHECK ("partialMinSeats" >= 1),
  ADD CONSTRAINT "monitoring_requests_filters_chk" CHECK (jsonb_typeof("filters") = 'object');

ALTER TABLE "monitoring_providers"
  ADD CONSTRAINT "monitoring_providers_failures_chk" CHECK ("consecutiveFailures" >= 0),
  ADD CONSTRAINT "monitoring_providers_lock_chk" CHECK (("lockedBy" IS NULL) = ("lockedUntil" IS NULL));

ALTER TABLE "search_executions"
  ADD CONSTRAINT "search_executions_duration_chk" CHECK ("durationMs" IS NULL OR "durationMs" >= 0),
  ADD CONSTRAINT "search_executions_count_chk" CHECK ("resultCount" IS NULL OR "resultCount" >= 0);

ALTER TABLE "availability_snapshots"
  ADD CONSTRAINT "availability_snapshots_seats_chk" CHECK ("availableSeats" IS NULL OR "availableSeats" >= 0),
  ADD CONSTRAINT "availability_snapshots_price_chk" CHECK ("price" IS NULL OR "price" >= 0),
  ADD CONSTRAINT "availability_snapshots_pax_chk" CHECK ("requestedPassengers" >= 1);

ALTER TABLE "notifications"
  ADD CONSTRAINT "notifications_attempts_chk" CHECK ("attempts" >= 0),
  ADD CONSTRAINT "notifications_sent_chk" CHECK ("deliveryStatus" <> 'SENT' OR "sentAt" IS NOT NULL);

ALTER TABLE "worker_runs"
  ADD CONSTRAINT "worker_runs_counts_chk"
    CHECK ("processedRequests" >= 0 AND "successfulChecks" >= 0 AND "failedChecks" >= 0 AND "skippedChecks" >= 0 AND "notificationsSent" >= 0),
  ADD CONSTRAINT "worker_runs_finished_chk" CHECK ("status" = 'RUNNING' OR "finishedAt" IS NOT NULL);

ALTER TABLE "provider_health"
  ADD CONSTRAINT "provider_health_counts_chk"
    CHECK ("successCount" >= 0 AND "failureCount" >= 0 AND "timeoutCount" >= 0 AND "blockedCount" >= 0 AND "totalDurationMs" >= 0);
