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

export const Technology = Schema.Literal(
  "manual",
  "rules_api",
  "rpa",
  "classic_ml",
  "ocr_llm_human_review",
  "llm_assistant",
  "template_automation",
  "none"
)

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
  humanControl: Schema.optional(Schema.String)
})

export const AnalysisResultSchema = Schema.Struct({
  summary: Schema.String,
  issues: Schema.Array(AnalysisIssueSchema),
  recommendations: Schema.Array(RecommendationSchema)
})
export type AnalysisResult = typeof AnalysisResultSchema.Type
export type Recommendation = typeof RecommendationSchema.Type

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
