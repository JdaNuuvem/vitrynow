import type { PrismaClient } from "@meucardapio/db";
import { IFOOD_ENABLED } from "@meucardapio/shared-types";
import { JobRunner, type JobRunnerOptions } from "./runner";
import { mpTokenRefreshJob } from "./mpTokenRefresh";
import { subscriptionNoticesJob } from "./subscriptionNotices";
import { menuRevalidateJob } from "./menuRevalidate";
import { techCleanupJob } from "./techCleanup";
import { queueWatchJob } from "./queueWatch";
import { paymentExpireJob } from "./paymentExpire";
import { refundRetryJob } from "./refundRetry";
import { paymentReconcileJob } from "./paymentReconcile";
import { scheduleReleaseJob } from "./scheduleRelease";
import { subscriptionTransitionJob } from "./subscriptionTransition";
import { dish3dPollJob } from "./dish3dPoll";
import { reelsConvertJob } from "./reelsConvert";
import { ifoodPollJob, ifoodSyncJob } from "./ifood";
import { whatsappOutboxJob } from "./whatsappOutbox";
import { paymentVerifyJob } from "./paymentVerify";
import type { Job } from "./types";

/**
 * Registro central dos jobs (ADR-0011 §3). Quem entrega um job acrescenta UMA linha aqui e uma
 * chave em `lockKeys.ts`; o teste de contrato (tests/jobs/registry.test.ts) confere nome, lock
 * único, intervalo e limite.
 * iFood: só entra com a chave `IFOOD_ENABLED` (shared-types) ligada; desligada, os jobs nem são agendados.
 */
export const registeredJobs: Job[] = [techCleanupJob, queueWatchJob, paymentExpireJob, paymentReconcileJob, paymentVerifyJob, refundRetryJob, mpTokenRefreshJob, menuRevalidateJob, subscriptionNoticesJob, scheduleReleaseJob, subscriptionTransitionJob, dish3dPollJob, reelsConvertJob, ...(IFOOD_ENABLED ? [ifoodPollJob, ifoodSyncJob] : []), whatsappOutboxJob];

export function createJobRunner(options: JobRunnerOptions & { db: PrismaClient }, jobs: Job[] = registeredJobs): JobRunner {
  const runner = new JobRunner(options);
  for (const job of jobs) runner.register(job);
  return runner;
}
