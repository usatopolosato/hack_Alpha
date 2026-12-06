import { Schema } from "effect"

export const ProcessFormat = Schema.Literal("json", "bpmn")
export const AnalyzeRequestSchema = Schema.Struct({
  fileName: Schema.String,
  format: ProcessFormat,
  content: Schema.String
})
export type AnalyzeRequest = typeof AnalyzeRequestSchema.Type

export const AnalysisIssueSchema = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  severity: Schema.Literal("low", "medium", "high"),
  stepId: Schema.optional(Schema.String),
  signal: Schema.String,
  evidence: Schema.String
})

export const TECHNOLOGIES = [
  "manual",
  "rules_api",
  "rpa",
  "classic_ml",
  "ocr_llm_human_review",
  "llm_assistant",
  "template_automation",
  "none"
] as const

export const Technology = Schema.Literal(...TECHNOLOGIES)

export const RecommendationSchema = Schema.Struct({
  id: Schema.String,
  issueId: Schema.String,
  stepId: Schema.String,
  methodName: Schema.String,
  technology: Technology,
  rationale: Schema.String,
  limitation: Schema.String,
  processingAssumption: Schema.optional(Schema.String),
  waitingAssumption: Schema.optional(Schema.String),
  humanControl: Schema.optional(Schema.String),
  needsManualReview: Schema.optional(Schema.Boolean)
})

export const AnalysisResultSchema = Schema.Struct({
  summary: Schema.String,
  issues: Schema.Array(AnalysisIssueSchema),
  recommendations: Schema.Array(RecommendationSchema),
  isOptimal: Schema.optional(Schema.Boolean),
  provider: Schema.optional(Schema.String),
  model: Schema.optional(Schema.String),
  warnings: Schema.optional(Schema.Array(Schema.String))
})
export type AnalysisResult = typeof AnalysisResultSchema.Type
export type Recommendation = typeof RecommendationSchema.Type

export const AiMode = Schema.Literal("local", "tunnel")
export type AiMode = typeof AiMode.Type

export const SetAiModeSchema = Schema.Struct({ mode: AiMode })

export const LocalModelStatusSchema = Schema.Struct({
  reachable: Schema.Boolean,
  ready: Schema.Boolean,
  modelAvailable: Schema.optional(Schema.Boolean),
  baseUrl: Schema.String,
  model: Schema.String,
  latencyMs: Schema.Number,
  models: Schema.optional(Schema.Array(Schema.String)),
  error: Schema.optional(Schema.String)
})
export type LocalModelStatus = typeof LocalModelStatusSchema.Type

export const JobAcceptedSchema = Schema.Struct({ job_id: Schema.String })
export const JobStatusSchema = Schema.Struct({
  job_id: Schema.String,
  status: Schema.Literal("pending", "completed", "failed"),
  result: Schema.optional(AnalysisResultSchema),
  error: Schema.optional(Schema.String)
})
export type JobStatus = typeof JobStatusSchema.Type

export const TunnelConfigSchema = Schema.Struct({
  tunnelUrl: Schema.String,
  sessionToken: Schema.String
})
export type TunnelConfig = typeof TunnelConfigSchema.Type
