import { Schema } from "effect"

export const ActionType = Schema.Literal(
  "data_entry",
  "document_analysis",
  "rule_check",
  "data_lookup",
  "expert_judgment",
  "approval",
  "notification",
  "reporting",
  "other"
)

export const AutomationPolicy = Schema.Literal("allow", "human_review", "manual_only")
export type AutomationPolicy = typeof AutomationPolicy.Type

export const ProcessStepSchema = Schema.Struct({
  step_id: Schema.String,
  name: Schema.String,
  role: Schema.String,
  action_type: ActionType,
  processing_min: Schema.Number,
  waiting_min: Schema.Number,
  error_rate: Schema.optional(Schema.Number),
  automation_policy: AutomationPolicy,
  next_steps: Schema.Array(Schema.String),
  description: Schema.optional(Schema.String)
})
export type ProcessStep = typeof ProcessStepSchema.Type

export const ProcessSchema = Schema.Struct({
  process_id: Schema.String,
  name: Schema.String,
  description: Schema.optional(Schema.String),
  monthly_volume: Schema.Number,
  hourly_cost_rub: Schema.Number,
  steps: Schema.Array(ProcessStepSchema)
})
export type Process = typeof ProcessSchema.Type

export class InvalidProcessError extends Error {
  readonly _tag = "InvalidProcessError"

  constructor(message: string) {
    super(message)
    this.name = "InvalidProcessError"
  }
}

const readableError = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error)
  return message.replace(/\s+/g, " ").trim().slice(0, 700)
}

export const decodeProcess = (input: unknown): Process => {
  let process: Process
  try {
    process = Schema.decodeUnknownSync(ProcessSchema, { onExcessProperty: "error" })(input)
  } catch (error) {
    throw new InvalidProcessError(`Process JSON is invalid: ${readableError(error)}`)
  }

  if (process.steps.length === 0) {
    throw new InvalidProcessError("Process must contain at least one step.")
  }
  if (process.steps.length > 30) {
    throw new InvalidProcessError("Process must contain at most 30 steps.")
  }
  if (!Number.isInteger(process.monthly_volume) || process.monthly_volume < 1) {
    throw new InvalidProcessError("monthly_volume must be a positive integer.")
  }
  if (process.hourly_cost_rub < 0) {
    throw new InvalidProcessError("hourly_cost_rub must be zero or greater.")
  }

  const ids = new Set<string>()
  for (const step of process.steps) {
    if (ids.has(step.step_id)) {
      throw new InvalidProcessError(`Duplicate step_id "${step.step_id}".`)
    }
    ids.add(step.step_id)
  }

  for (const step of process.steps) {
    if (step.processing_min < 0 || step.waiting_min < 0) {
      throw new InvalidProcessError(`Step "${step.step_id}" has a negative duration.`)
    }
    if (step.error_rate !== undefined && (step.error_rate < 0 || step.error_rate > 1)) {
      throw new InvalidProcessError(`Step "${step.step_id}" has an error_rate outside 0..1.`)
    }
    if (new Set(step.next_steps).size !== step.next_steps.length) {
      throw new InvalidProcessError(`Step "${step.step_id}" repeats a next_steps entry.`)
    }
    for (const next of step.next_steps) {
      if (!ids.has(next)) {
        throw new InvalidProcessError(`Step "${step.step_id}" points to unknown next step "${next}".`)
      }
    }
  }

  return process
}

export type AuditThresholds = {
  waitingSharePct: number
  activeSharePct: number
  errorRateThreshold: number
  minWaitingMin: number
  minProcessingMin: number
}

export const DEFAULT_AUDIT_THRESHOLDS: AuditThresholds = {
  waitingSharePct: 15,
  activeSharePct: 20,
  errorRateThreshold: 0.05,
  minWaitingMin: 10,
  minProcessingMin: 5
}

export type SignalCode = "HIGH_WAITING" | "HIGH_LABOR" | "HIGH_ERROR_RATE"
export type SignalSeverity = "low" | "medium" | "high"

export type DiagnosticSignal = {
  code: SignalCode
  severity: SignalSeverity
  stepId: string
  stepName: string
  observedValue: number
  thresholdValue: number
  evidence: string
}

const round = (value: number, digits = 2): number => {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

const policyNote = (step: ProcessStep): string => {
  if (step.automation_policy === "manual_only") {
    return " Policy manual_only: execution must stay manual; only organisational waiting changes are allowed."
  }
  if (step.automation_policy === "human_review") {
    return " Policy human_review: any automated proposal must name a concrete human control."
  }
  return ""
}

const waitingSeverity = (waiting: number, share: number, threshold: number): SignalSeverity =>
  waiting >= 120 || share >= Math.max(threshold * 2, 30) ? "high" : "medium"

const activeSeverity = (share: number, threshold: number): SignalSeverity =>
  share >= threshold * 2 ? "high" : "medium"

const errorSeverity = (rate: number, threshold: number): SignalSeverity =>
  rate >= threshold * 2 ? "high" : "medium"

export const diagnose = (
  process: Process,
  thresholds: AuditThresholds = DEFAULT_AUDIT_THRESHOLDS
): DiagnosticSignal[] => {
  const activeTotal = process.steps.reduce((sum, step) => sum + step.processing_min, 0)
  const signals: DiagnosticSignal[] = []

  for (const step of process.steps) {
    const cycle = step.processing_min + step.waiting_min
    const waitingShare = cycle > 0 ? (step.waiting_min / cycle) * 100 : 0
    const activeShare = activeTotal > 0 ? (step.processing_min / activeTotal) * 100 : 0

    if (
      step.waiting_min >= thresholds.minWaitingMin &&
      waitingShare >= thresholds.waitingSharePct
    ) {
      signals.push({
        code: "HIGH_WAITING",
        severity: waitingSeverity(step.waiting_min, waitingShare, thresholds.waitingSharePct),
        stepId: step.step_id,
        stepName: step.name,
        observedValue: step.waiting_min,
        thresholdValue: thresholds.waitingSharePct,
        evidence:
          `Waiting ${round(step.waiting_min)} min = ${waitingShare.toFixed(1)}% of the step cycle ` +
          `(threshold ${thresholds.waitingSharePct}%, floor ${thresholds.minWaitingMin} min).` +
          policyNote(step)
      })
    }

    if (
      step.processing_min >= thresholds.minProcessingMin &&
      activeShare >= thresholds.activeSharePct
    ) {
      signals.push({
        code: "HIGH_LABOR",
        severity: activeSeverity(activeShare, thresholds.activeSharePct),
        stepId: step.step_id,
        stepName: step.name,
        observedValue: round(step.processing_min),
        thresholdValue: thresholds.activeSharePct,
        evidence:
          `Active ${round(step.processing_min)} min = ${activeShare.toFixed(1)}% of total active time ` +
          `(threshold ${thresholds.activeSharePct}%, floor ${thresholds.minProcessingMin} min).` +
          policyNote(step)
      })
    }

    if (
      step.error_rate !== undefined &&
      step.error_rate >= thresholds.errorRateThreshold
    ) {
      signals.push({
        code: "HIGH_ERROR_RATE",
        severity: errorSeverity(step.error_rate, thresholds.errorRateThreshold),
        stepId: step.step_id,
        stepName: step.name,
        observedValue: step.error_rate,
        thresholdValue: thresholds.errorRateThreshold,
        evidence:
          `error_rate ${(step.error_rate * 100).toFixed(1)}% at threshold ` +
          `${(thresholds.errorRateThreshold * 100).toFixed(0)}%. This is diagnostic only: ` +
          "no hours or cost are derived from it." +
          policyNote(step)
      })
    }
  }

  return signals
}

export const describeThresholds = (thresholds: AuditThresholds): string =>
  [
    `waiting >= ${thresholds.minWaitingMin} min and >= ${thresholds.waitingSharePct}% of the step cycle`,
    `active >= ${thresholds.minProcessingMin} min and >= ${thresholds.activeSharePct}% of total active time`,
    `error_rate >= ${(thresholds.errorRateThreshold * 100).toFixed(0)}%`
  ].join("; ")
