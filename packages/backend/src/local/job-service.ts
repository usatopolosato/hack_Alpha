import { randomUUID } from "node:crypto"
import type { AnalysisResult, LocalModelStatus } from "../contracts.js"
import type { LlmClient } from "./llm-client.js"
import { runLocalHarness } from "./harness.js"
import type { AuditThresholds, Process } from "./process.js"

export type LocalJob = {
  job_id: string
  status: "pending" | "completed" | "failed"
  result?: AnalysisResult
  error?: string
}

export class LocalJobNotFoundError extends Error {
  readonly _tag = "LocalJobNotFoundError"

  constructor(jobId: string) {
    super(`Local analysis job "${jobId}" was not found in this backend session.`)
    this.name = "LocalJobNotFoundError"
  }
}

export type LocalJobServiceOptions = {
  client: LlmClient
  thresholds?: AuditThresholds
  maxRetries?: number
}

export type LocalJobService = {
  submit: (process: Process) => { job_id: string }
  has: (jobId: string) => boolean
  status: (jobId: string) => LocalJob
  probe: () => Promise<LocalModelStatus>
}

const modelAvailable = (model: string, models: string[]): boolean | undefined => {
  if (models.length === 0) return undefined
  return models.some(
    (candidate) =>
      candidate === model ||
      candidate.startsWith(`${model}:`) ||
      model.startsWith(`${candidate}:`)
  )
}

export const createLocalJobService = (
  options: LocalJobServiceOptions
): LocalJobService => {
  const jobs = new Map<string, LocalJob>()
  const queue: Array<{ jobId: string; process: Process }> = []
  let running = false

  const drain = async (): Promise<void> => {
    if (running) return
    running = true
    try {
      while (queue.length > 0) {
        const item = queue.shift()
        if (!item) break
        try {
          const outcome = await runLocalHarness(item.process, {
            client: options.client,
            thresholds: options.thresholds,
            maxRetries: options.maxRetries
          })
          jobs.set(item.jobId, {
            job_id: item.jobId,
            status: "completed",
            result: outcome.result
          })
        } catch (error) {
          jobs.set(item.jobId, {
            job_id: item.jobId,
            status: "failed",
            error: (error instanceof Error ? error.message : String(error)).slice(0, 1_200)
          })
        }
      }
    } finally {
      running = false
    }
  }

  return {
    submit: (process) => {
      const jobId = `local-${randomUUID()}`
      jobs.set(jobId, { job_id: jobId, status: "pending" })
      queue.push({ jobId, process })
      void drain()
      return { job_id: jobId }
    },
    has: (jobId) => jobs.has(jobId),
    status: (jobId) => {
      const job = jobs.get(jobId)
      if (!job) throw new LocalJobNotFoundError(jobId)
      return job
    },
    probe: async () => {
      const started = Date.now()
      const baseUrl = options.client.config.baseUrl
      const model = options.client.config.model
      try {
        const models = await options.client.listModels()
        const available = modelAvailable(model, models)
        return {
          reachable: true,
          ready: true,
          modelAvailable: available,
          baseUrl,
          model,
          latencyMs: Date.now() - started,
          ...(models.length > 0 ? { models } : {})
        }
      } catch (error) {
        return {
          reachable: false,
          ready: false,
          baseUrl,
          model,
          latencyMs: Date.now() - started,
          error: (error instanceof Error ? error.message : String(error)).slice(0, 700)
        }
      }
    }
  }
}
