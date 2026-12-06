import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

type Format = "json" | "bpmn"
type Technology = "manual" | "rules_api" | "rpa" | "classic_ml" | "ocr_llm_human_review" | "llm_assistant" | "template_automation" | "none"
type Step = {
  step_id: string
  name: string
  role?: string
  action_type?: string
  automation_policy?: "allow" | "human_review" | "manual_only"
  processing_min?: number
  waiting_min?: number
  error_rate?: number
}
type ProcessModel = {
  name: string
  steps: Step[]
  monthly_volume?: number
  hourly_cost_rub?: number
  hasJsonMetrics: boolean
}
type ProcessDocument = { fileName: string; format: Format; content: string }
type Issue = { id: string; title: string; severity: "low" | "medium" | "high"; stepId?: string; signal: string; evidence: string }
type Recommendation = {
  id: string
  issueId: string
  stepId: string
  methodName: string
  technology: Technology
  rationale: string
  limitation: string
  processingAssumption?: string
  waitingAssumption?: string
  humanControl?: string
  needsManualReview?: boolean
}
type AnalysisResult = {
  summary: string
  issues: Issue[]
  recommendations: Recommendation[]
  isOptimal?: boolean
  provider?: string
  model?: string
  warnings?: string[]
}
type JobStatus = { job_id: string; status: "pending" | "completed" | "failed"; result?: AnalysisResult; error?: string }
type AiMode = "local" | "tunnel"
type AiConfig = {
  mode: AiMode
  tunnelUrl: string
  tokenConfigured: boolean
  local: { baseUrl: string; model: string }
}
type LocalModelStatus = {
  reachable: boolean
  ready: boolean
  modelAvailable?: boolean
  baseUrl: string
  model: string
  latencyMs: number
  models?: string[]
  error?: string
}
type Override = {
  technology: Technology
  rationale: string
  processingMin: number | null
  waitingMin: number | null
  processingAssumption: string
  waitingAssumption: string
  humanControl: string
}
type Overrides = Record<string, Override>

const technologies: { value: Technology; label: string }[] = [
  { value: "manual", label: "Manual" },
  { value: "rules_api", label: "Rules + API" },
  { value: "rpa", label: "RPA" },
  { value: "classic_ml", label: "Classic ML" },
  { value: "ocr_llm_human_review", label: "OCR / LLM + human review" },
  { value: "llm_assistant", label: "LLM assistant" },
  { value: "template_automation", label: "Template automation" },
  { value: "none", label: "No change" }
]

class ApiError extends Error {}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers }
  })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(body.error ?? body.detail ?? `Request failed (${response.status}).`)
  return body as T
}

function parseDocument(fileName: string, content: string): { format: Format; process: ProcessModel } {
  const format: Format = /\.(bpmn|xml)$/i.test(fileName) ? "bpmn" : "json"
  if (format === "json") {
    const data = JSON.parse(content)
    if (!Array.isArray(data.steps) || data.steps.length === 0) throw new Error("This JSON file has no process steps array.")
    const steps: Step[] = data.steps.map((step: Record<string, unknown>, index: number) => {
      if (typeof step.step_id !== "string" || typeof step.name !== "string") throw new Error(`Step ${index + 1} needs step_id and name.`)
      return {
        step_id: step.step_id,
        name: step.name,
        role: typeof step.role === "string" ? step.role : undefined,
        action_type: typeof step.action_type === "string" ? step.action_type : undefined,
        automation_policy: step.automation_policy === "manual_only" || step.automation_policy === "human_review" ? step.automation_policy : "allow",
        processing_min: typeof step.processing_min === "number" ? step.processing_min : undefined,
        waiting_min: typeof step.waiting_min === "number" ? step.waiting_min : undefined,
        error_rate: typeof step.error_rate === "number" ? step.error_rate : undefined
      }
    })
    return {
      format,
      process: {
        name: typeof data.name === "string" ? data.name : fileName,
        steps,
        monthly_volume: typeof data.monthly_volume === "number" ? data.monthly_volume : undefined,
        hourly_cost_rub: typeof data.hourly_cost_rub === "number" ? data.hourly_cost_rub : undefined,
        hasJsonMetrics: true
      }
    }
  }

  const xml = new DOMParser().parseFromString(content, "application/xml")
  if (xml.querySelector("parsererror")) throw new Error("The BPMN/XML file could not be parsed.")
  const taskKinds = ["task", "userTask", "serviceTask", "manualTask", "scriptTask", "sendTask", "receiveTask", "businessRuleTask", "callActivity"]
  const steps: Step[] = taskKinds.flatMap((kind) => Array.from(xml.getElementsByTagNameNS("*", kind))).map((node, index) => ({
    step_id: node.getAttribute("id") ?? `task-${index + 1}`,
    name: node.getAttribute("name") ?? node.getAttribute("id") ?? `Task ${index + 1}`,
    automation_policy: "allow"
  }))
  if (steps.length === 0) throw new Error("No BPMN task elements were found in this file.")
  return { format, process: { name: fileName, steps, hasJsonMetrics: false } }
}

function getTotals(steps: Step[], overrides: Overrides, volume: number, hourlyCost: number) {
  const active = steps.reduce((sum, step) => sum + (overrides[step.step_id]?.processingMin ?? step.processing_min ?? 0), 0)
  const waiting = steps.reduce((sum, step) => sum + (overrides[step.step_id]?.waitingMin ?? step.waiting_min ?? 0), 0)
  const monthlyHours = volume * active / 60
  return { active, waiting, cycle: active + waiting, monthlyHours, monthlyCost: monthlyHours * hourlyCost }
}

const formatNumber = (value: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(value)

export function App() {
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<AiMode>("local")
  const [modeError, setModeError] = useState("")
  const [tunnelUrl, setTunnelUrl] = useState("")
  const [sessionToken, setSessionToken] = useState("")
  const [tokenConfigured, setTokenConfigured] = useState(false)
  const [document, setDocument] = useState<ProcessDocument | null>(null)
  const [process, setProcess] = useState<ProcessModel | null>(null)
  const [overrides, setOverrides] = useState<Overrides>({})
  const [jobId, setJobId] = useState<string | null>(null)
  const [auditResult, setAuditResult] = useState<AnalysisResult | null>(null)
  const [disclosureOpen, setDisclosureOpen] = useState(false)
  const [notice, setNotice] = useState("Choose a JSON or BPMN file to begin.")
  const [fileError, setFileError] = useState("")

  const configQuery = useQuery({
    queryKey: ["ai-config"],
    queryFn: () => api<AiConfig>("/api/ai/config")
  })

  useEffect(() => {
    if (configQuery.data) {
      setMode(configQuery.data.mode)
      setTunnelUrl(configQuery.data.tunnelUrl)
      setTokenConfigured(configQuery.data.tokenConfigured)
    }
  }, [configQuery.data])

  const localStatusQuery = useQuery({
    queryKey: ["local-status"],
    queryFn: () => api<LocalModelStatus>("/api/ai/local/status"),
    enabled: mode === "local",
    refetchInterval: mode === "local" ? 10_000 : false
  })

  const modeMutation = useMutation({
    mutationFn: (next: AiMode) => api<{ mode: AiMode }>("/api/ai/mode", {
      method: "PUT",
      body: JSON.stringify({ mode: next })
    }),
    onSuccess: ({ mode: saved }) => {
      setMode(saved)
      setModeError("")
      void queryClient.invalidateQueries({ queryKey: ["ai-config"] })
      void queryClient.invalidateQueries({ queryKey: ["local-status"] })
    },
    onError: (error) => {
      setModeError(error.message)
      void queryClient.invalidateQueries({ queryKey: ["ai-config"] })
    }
  })

  const switchMode = (next: AiMode) => {
    if (next === mode) return
    setMode(next)
    setModeError("")
    modeMutation.mutate(next)
  }

  const configMutation = useMutation({
    mutationFn: () => api<{ configured: boolean }>("/api/ai/config", {
      method: "PUT",
      body: JSON.stringify({ tunnelUrl: tunnelUrl.trim(), sessionToken: sessionToken.trim() })
    }),
    onSuccess: () => {
      setSessionToken("")
      setTokenConfigured(true)
      setNotice("Colab session settings saved in backend memory.")
      void queryClient.invalidateQueries({ queryKey: ["ai-config"] })
    }
  })

  const analyzeMutation = useMutation({
    mutationFn: (input: ProcessDocument) => api<{ job_id: string }>("/api/ai/analyze", {
      method: "POST",
      body: JSON.stringify(input)
    }),
    onSuccess: ({ job_id }) => {
      setAuditResult(null)
      setJobId(job_id)
      setNotice(`Analysis job ${job_id} submitted. Results are checked every four seconds.`)
    }
  })

  const auditMutation = useMutation({
    mutationFn: (input: ProcessDocument) => api<AnalysisResult>("/api/ai/diagnose", {
      method: "POST",
      body: JSON.stringify(input)
    }),
    onSuccess: (data) => {
      setJobId(null)
      setAuditResult(data)
      setNotice("Deterministic audit completed locally. No AI model was called.")
    }
  })

  const jobQuery = useQuery({
    queryKey: ["analysis-job", jobId],
    queryFn: () => api<JobStatus>(`/api/ai/status/${encodeURIComponent(jobId!)}`),
    enabled: Boolean(jobId),
    refetchInterval: (query) => query.state.data?.status === "pending" ? 4000 : false
  })

  useEffect(() => {
    if (jobQuery.data?.status === "completed") setNotice("Analysis completed. Review proposals before applying them to To-Be.")
    if (jobQuery.data?.status === "failed") setNotice(`Analysis failed: ${jobQuery.data.error ?? "Unknown model error."}`)
  }, [jobQuery.data])

  const onFile = async (file?: File) => {
    if (!file) return
    setFileError("")
    setJobId(null)
    setAuditResult(null)
    try {
      const content = await file.text()
      if (content.length > 100_000) throw new Error("For this prototype, process files must be at most 100,000 characters.")
      const parsed = parseDocument(file.name, content)
      const nextOverrides: Overrides = Object.fromEntries(parsed.process.steps.map((step) => [step.step_id, {
        technology: "manual",
        rationale: "No change selected.",
        processingMin: step.processing_min ?? null,
        waitingMin: step.waiting_min ?? null,
        processingAssumption: "",
        waitingAssumption: "",
        humanControl: ""
      }]))
      setDocument({ fileName: file.name, format: parsed.format, content })
      setProcess(parsed.process)
      setOverrides(nextOverrides)
      setNotice(
        mode === "local"
          ? `${file.name} loaded locally. In local mode the process stays on this machine.`
          : `${file.name} loaded locally. Nothing is sent until you confirm the disclosure.`
      )
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "Could not read the file.")
    }
  }

  const result = jobQuery.data?.status === "completed" ? jobQuery.data.result : auditResult ?? undefined
  const asIsTotals = useMemo(() => process?.hasJsonMetrics && process.monthly_volume !== undefined && process.hourly_cost_rub !== undefined
    ? getTotals(process.steps, Object.fromEntries(process.steps.map((step) => [step.step_id, { processingMin: step.processing_min ?? 0, waitingMin: step.waiting_min ?? 0 } as Override])), process.monthly_volume, process.hourly_cost_rub)
    : null, [process])
  const toBeTotals = useMemo(() => process?.hasJsonMetrics && process.monthly_volume !== undefined && process.hourly_cost_rub !== undefined
    ? getTotals(process.steps, overrides, process.monthly_volume, process.hourly_cost_rub)
    : null, [process, overrides])

  const updateOverride = (stepId: string, patch: Partial<Override>) => {
    setOverrides((current) => ({ ...current, [stepId]: { ...current[stepId], ...patch } }))
    setNotice(`To-Be assumptions updated for ${stepId}. The As-Is baseline is unchanged.`)
  }

  const applyRecommendation = (recommendation: Recommendation) => {
    if (recommendation.needsManualReview) return
    const step = process?.steps.find((item) => item.step_id === recommendation.stepId)
    if (!step) return
    updateOverride(step.step_id, {
      technology: recommendation.technology,
      rationale: `${recommendation.methodName}: ${recommendation.rationale}`,
      processingAssumption: recommendation.processingAssumption ?? "",
      waitingAssumption: recommendation.waitingAssumption ?? "",
      humanControl: recommendation.humanControl ?? ""
    })
    setNotice(`Applied ${recommendation.methodName} to the local To-Be scenario for ${step.name}. Times were not changed.`)
  }

  const localReady = mode === "local" && localStatusQuery.data?.reachable === true
  const tunnelReady = mode === "tunnel" && Boolean(tunnelUrl && (sessionToken.trim() || tokenConfigured))
  const canSend = Boolean(document && (mode === "local" ? localReady : tunnelReady) && !analyzeMutation.isPending)

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand-mark">PA</div>
        <div>
          <div className="eyebrow">AI PROCESS ARCHITECT · PROTOTYPE</div>
          <h1>Process improvement, with the evidence in view.</h1>
          <p className="subtitle">A local-first process audit with an evidence-based local LLM harness; the Colab tunnel remains an optional path.</p>
        </div>
        <span className="prototype-badge">Prototype</span>
      </header>

      <section className="question-banner">
        <span className="banner-dot" />
        <div><strong>Question this prototype tests</strong><br />Can a deterministic signal produce one constrained local-model proposal, pass schema and policy checks, and be applied to a separate To-Be scenario without leaving the machine or changing As-Is?</div>
      </section>

      <div className="layout">
        <section className="main-column">
          <section className="panel process-panel">
            <div className="section-heading">
              <div><div className="eyebrow">01 · INPUT</div><h2>Choose a process</h2></div>
              <span className={`format-pill ${document ? "active" : ""}`}>{document ? document.format.toUpperCase() : "No file"}</span>
            </div>
            <p className="muted">The file stays in this browser until you run analysis. Local mode uses the supplied JSON metrics; BPMN/XML remains available through the optional Colab path.</p>
            <label className="file-drop">
              <input type="file" accept=".json,.bpmn,.xml,application/json,application/xml,text/xml" onChange={(event) => void onFile(event.target.files?.[0])} />
              <span className="upload-icon">↑</span>
              <span><strong>{document ? document.fileName : "Select JSON or BPMN 2.0 XML"}</strong><small>Max 100,000 characters · try Test data/processes/P001.json</small></span>
              <span className="choose-button">Browse</span>
            </label>
            {fileError && <p className="error-text">{fileError}</p>}
            {process && <div className="process-summary"><strong>{process.name}</strong><span>{process.steps.length} steps · As-Is snapshot kept separate from To-Be</span></div>}
            {process && <ol className="step-list">{process.steps.map((step) => <li key={step.step_id}><span className="step-index">{step.step_id}</span><span>{step.name}<small>{step.role ?? "Task"} · {step.automation_policy ?? "allow"}</small></span></li>)}</ol>}
          </section>

          <section className="panel result-panel">
            <div className="section-heading">
              <div><div className="eyebrow">02 · ANALYSIS</div><h2>Audit findings</h2></div>
              <span className={`job-pill ${jobQuery.data?.status ?? (auditMutation.isPending ? "pending" : "idle")}`}>{jobQuery.data?.status ?? (analyzeMutation.isPending ? "submitting" : auditMutation.isPending ? "running" : auditResult ? "deterministic" : "idle")}</span>
            </div>
            {!result && !jobQuery.isFetching && <div className="empty-state"><div className="empty-symbol">✳</div><strong>Findings will appear here</strong><span>Run a deterministic audit without AI, or start the local model / Colab session for proposals.</span></div>}
            {jobQuery.data?.status === "pending" && <div className="pending-state"><span className="spinner" /><div><strong>{mode === "local" ? "The local model is reviewing the process" : "AirLLM is reviewing the process"}</strong><span>{mode === "local" ? "Each diagnostic signal gets its own structured request. The first call may load the model." : "The notebook loads the model on the first request. This may take a few minutes."}</span></div></div>}
            {jobQuery.isError && <div className="error-box"><strong>Could not read the analysis job.</strong><span>{jobQuery.error.message}</span><small>The backend may have restarted; jobs live in memory only.</small></div>}
            {jobQuery.data?.status === "failed" && <div className="error-box"><strong>The AI job failed.</strong><span>{jobQuery.data.error}</span><small>Local process data and the To-Be scenario are still available.</small></div>}
            {result && <>
              <div className="analysis-summary"><span className="summary-icon">✦</span><p>{result.summary}</p></div>
              {result.isOptimal && <div className="optimal-state"><strong>Optimal</strong><span>No material change is proposed. This result did not call the local model.</span></div>}
              {result.warnings && result.warnings.length > 0 && <div className="warning-box"><strong>Manual review needed</strong>{result.warnings.map((warning) => <span key={warning}>{warning}</span>)}</div>}
              <h3 className="subhead">Process signals <span>{result.issues.length}</span></h3>
              {result.issues.length === 0 && <p className="muted">No material issues were returned for this process.</p>}
              <div className="issue-list">{result.issues.map((issue) => <article className="issue-card" key={issue.id}>
                <div className="issue-top"><span className={`severity ${issue.severity}`}>{issue.severity}</span><span className="issue-step">{issue.stepId ?? "Process-wide"}</span></div>
                <h3>{issue.title}</h3><p>{issue.signal}</p><small>Observed: {issue.evidence}</small>
              </article>)}</div>
              <h3 className="subhead">Improvement proposals <span>{result.recommendations.length}</span></h3>
              {result.recommendations.length === 0 && <p className="muted">No change is a valid outcome when the available evidence does not justify a proposal.</p>}
              <div className="recommendation-list">{result.recommendations.map((recommendation) => {
                const step = process?.steps.find((item) => item.step_id === recommendation.stepId)
                const violatesPolicy = step?.automation_policy === "manual_only" && !["manual", "none"].includes(recommendation.technology)
                const missingHumanControl = step?.automation_policy === "human_review" && recommendation.technology !== "manual" && recommendation.technology !== "none" && !recommendation.humanControl
                const needsManualReview = recommendation.needsManualReview === true
                return <article className={`recommendation-card ${needsManualReview ? "manual-review" : ""}`} key={recommendation.id}>
                  <div className="rec-heading"><span className="rec-icon">↗</span><div><span className="eyebrow">{recommendation.methodName}</span><h3>{step?.name ?? recommendation.stepId}</h3></div><span className="technology-tag">{technologies.find((item) => item.value === recommendation.technology)?.label}</span></div>
                  <p>{recommendation.rationale}</p>
                  <div className="rec-meta"><strong>Limit</strong><span>{recommendation.limitation}</span></div>
                  {recommendation.humanControl && <div className="rec-meta"><strong>Human control</strong><span>{recommendation.humanControl}</span></div>}
                  {needsManualReview && <p className="error-text">The model did not produce a valid proposal after the allowed retries. This safe no-change fallback needs a human decision.</p>}
                  {violatesPolicy && <p className="error-text">This conflicts with the step's manual_only policy and cannot be applied.</p>}
                  {missingHumanControl && <p className="error-text">Add a concrete human check before applying this human_review recommendation.</p>}
                  <button className="apply-button" disabled={!step || needsManualReview || violatesPolicy || missingHumanControl} onClick={() => applyRecommendation(recommendation)}>
                    {needsManualReview ? "Needs manual review" : overrides[recommendation.stepId]?.technology === recommendation.technology && overrides[recommendation.stepId]?.rationale.startsWith(recommendation.methodName) ? "Applied to To-Be" : "Apply to To-Be"}
                  </button>
                </article>
              })}</div>
            </>}
          </section>
        </section>

        <aside className="side-column">
          <section className="panel connection-panel">
            <div className="section-heading"><div><div className="eyebrow">AI CONNECTION</div><h2>{mode === "local" ? "Local model" : "Colab tunnel"}</h2></div><span className={`connection-indicator ${(mode === "local" ? localStatusQuery.data?.reachable : tunnelUrl && (sessionToken.trim() || tokenConfigured)) ? "configured" : ""}`} /></div>
            <div className="mode-toggle">
              <button className={mode === "local" ? "active" : ""} onClick={() => switchMode("local")}>Local model</button>
              <button className={mode === "tunnel" ? "active" : ""} onClick={() => switchMode("tunnel")}>Colab tunnel</button>
            </div>
            {modeError && <p className="error-text">{modeError}</p>}
            {mode === "local" ? <>
              <div className={`local-card ${localStatusQuery.data?.reachable ? "ready" : ""}`}>
                <span className="local-dot" />
                <div>
                  <strong>{localStatusQuery.data?.reachable ? "Local endpoint reachable" : localStatusQuery.isLoading ? "Checking local model..." : "Local model is not reachable"}</strong>
                  <span>{configQuery.data?.local.model ?? "qwen2.5-coder:14b"} · {configQuery.data?.local.baseUrl ?? "http://127.0.0.1:11434/v1"}</span>
                </div>
              </div>
              {localStatusQuery.data?.reachable && localStatusQuery.data.modelAvailable === false && <p className="error-text">The endpoint is up, but the configured model is not listed. Pull it before running analysis.</p>}
              {localStatusQuery.data?.error && <p className="error-text">{localStatusQuery.data.error}</p>}
              <div className="connection-note"><span>i</span><p>Start the endpoint with <code>bun run llm:start</code> (or <code>ollama serve</code>) and pull the configured model. The process stays on this machine.</p></div>
            </> : <>
            <label className="field-label" htmlFor="tunnel-url">Quick Tunnel URL</label>
            <input id="tunnel-url" className="text-input" placeholder="https://words.trycloudflare.com" value={tunnelUrl} onChange={(event) => setTunnelUrl(event.target.value)} />
            <label className="field-label" htmlFor="session-token">One-session token</label>
            <input id="session-token" className="text-input" type="password" placeholder={tokenConfigured ? "Using backend environment token" : "Paste token printed by Colab"} value={sessionToken} onChange={(event) => setSessionToken(event.target.value)} />
            <button className="secondary-button full" onClick={() => configMutation.mutate()} disabled={configMutation.isPending || !tunnelUrl.trim()}>{configMutation.isPending ? "Saving…" : "Save session"}</button>
            {configMutation.isError && <p className="error-text">{configMutation.error.message}</p>}
            {configMutation.isSuccess && <p className="success-text">Session settings saved in memory.</p>}
            <div className="connection-note"><span>i</span><p>Colab prints a new URL and token each session. Keep its notebook cell running while you analyze.</p></div>
            </>}
          </section>

          <section className="panel action-panel">
            <div className="eyebrow">READY WHEN YOU ARE</div>
            <h2>Run AI analysis</h2>
            <p className="muted">{mode === "local" ? "A background job runs against the local model. This app checks status every four seconds." : "A background job starts in Colab. This app checks status every four seconds."}</p>
            <button className="secondary-button full" disabled={!document || auditMutation.isPending} onClick={() => document && auditMutation.mutate(document)}>
              {auditMutation.isPending ? "Auditing…" : "Run deterministic audit (no AI)"}<span>→</span>
            </button>
            {auditMutation.isError && <p className="error-text">{auditMutation.error.message}</p>}
            <button className="primary-button full" disabled={!canSend} onClick={() => setDisclosureOpen(true)}>
              {analyzeMutation.isPending ? "Submitting…" : "Review disclosure & analyze"}<span>→</span>
            </button>
            {analyzeMutation.isError && <p className="error-text">{analyzeMutation.error.message}</p>}
            <div className="current-state"><div className="state-header"><span className="state-live" /> Current state</div><p>{notice}</p>{jobId && <small>Job ID · {jobId}</small>}</div>
          </section>

          {process && <section className="panel tobe-panel">
            <div className="section-heading"><div><div className="eyebrow">03 · SCENARIO</div><h2>To-Be simulation</h2></div><span className="format-pill active">Editable</span></div>
            <p className="muted">Applied proposals change this separate scenario. The uploaded As-Is snapshot remains untouched.</p>
            <div className="override-list">{process.steps.map((step) => {
              const value = overrides[step.step_id]
              const choices = step.automation_policy === "manual_only" ? technologies.filter((item) => item.value === "manual" || item.value === "none") : technologies
              return <article className="override-row" key={step.step_id}>
                <div className="override-title"><strong>{step.name}</strong><small>{step.step_id} · {step.automation_policy ?? "allow"}</small></div>
                <label className="field-label">Technology</label>
                <select className="text-input" value={value.technology} onChange={(event) => updateOverride(step.step_id, { technology: event.target.value as Technology })}>
                  {choices.map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}
                </select>
                <div className="time-fields">
                  <label><span>Active min</span><input type="number" min="0" step="0.1" value={value.processingMin ?? ""} placeholder="—" onChange={(event) => updateOverride(step.step_id, { processingMin: event.target.value === "" ? null : Number(event.target.value) })} /></label>
                  <label><span>Waiting min</span><input type="number" min="0" step="0.1" value={value.waitingMin ?? ""} placeholder="—" onChange={(event) => updateOverride(step.step_id, { waitingMin: event.target.value === "" ? null : Number(event.target.value) })} /></label>
                </div>
                <label className="field-label">Effect assumption (active time)</label>
                <input className="text-input" value={value.processingAssumption} onChange={(event) => updateOverride(step.step_id, { processingAssumption: event.target.value })} placeholder="Why would active time change?" />
                <label className="field-label">Effect assumption (waiting time)</label>
                <input className="text-input" value={value.waitingAssumption} onChange={(event) => updateOverride(step.step_id, { waitingAssumption: event.target.value })} placeholder="Why would queue time change?" />
                {step.automation_policy === "human_review" && value.technology !== "manual" && value.technology !== "none" && <>
                  <label className="field-label">Required human check</label>
                  <input className="text-input" value={value.humanControl} onChange={(event) => updateOverride(step.step_id, { humanControl: event.target.value })} placeholder="Who checks or confirms the result?" />
                </>}
                {value.humanControl && <div className="human-control"><strong>Human control</strong><span>{value.humanControl}</span></div>}
                <div className="override-rationale">{value.rationale}</div>
              </article>
            })}</div>
            {asIsTotals && toBeTotals ? <>
              <div className="metric-title">As-Is vs To-Be · expected linear totals</div>
              <div className="metrics-table">
                <div className="metric-head"><span>Metric</span><span>As-Is</span><span>To-Be</span></div>
                {[["Active min", asIsTotals.active, toBeTotals.active], ["Waiting min", asIsTotals.waiting, toBeTotals.waiting], ["Cycle min", asIsTotals.cycle, toBeTotals.cycle], ["Labor hours / mo", asIsTotals.monthlyHours, toBeTotals.monthlyHours], ["Labor cost / mo", asIsTotals.monthlyCost, toBeTotals.monthlyCost]].map(([label, before, after]) => <div className="metric-row" key={String(label)}><span>{label}</span><strong>{formatNumber(Number(before))}</strong><strong>{formatNumber(Number(after))}</strong></div>)}
              </div>
              <p className="formula-note">Cycle = active + waiting. Monthly labor hours = volume × active / 60; cost = hours × hourly rate. Error rate is diagnostic only. Numeric changes are editable hypotheses.</p>
            </> : <div className="formula-note">This BPMN file has no timing fields for the supplied KPI formulas. Technology choices are kept in the To-Be draft; import a JSON process with timing values to see the linear calculator.</div>}
          </section>}
        </aside>
      </div>

      <footer>{mode === "local" ? "Prototype path — local TypeScript app → local OpenAI-compatible model → no results are persisted" : "Prototype path — local TypeScript app → Cloudflare Quick Tunnel → Google Colab → no results are persisted"}</footer>

      {disclosureOpen && document && <div className="modal-backdrop" role="presentation">
        <section className="disclosure-modal" role="dialog" aria-modal="true" aria-labelledby="disclosure-title">
          <div className="modal-icon">!</div>
          <div className="eyebrow">{mode === "local" ? "LOCAL AI ANALYSIS" : "EXTERNAL AI ANALYSIS"}</div>
          <h2 id="disclosure-title">{mode === "local" ? "The process stays on this machine." : "This process will leave your local app."}</h2>
          {mode === "local" ? <>
            <p>The complete contents of <strong>{document.fileName}</strong> will be sent to the local OpenAI-compatible endpoint at <strong>{configQuery.data?.local.baseUrl ?? "http://127.0.0.1:11434/v1"}</strong> using <strong>{configQuery.data?.local.model ?? "qwen2.5-coder:14b"}</strong>. This app does not send it to a cloud AI service.</p>
            <p className="modal-warning">The endpoint and model are chosen by whoever runs this prototype. Use only a model and machine you trust, and use synthetic or approved data.</p>
          </> : <>
            <p>The complete contents of <strong>{document.fileName}</strong> will be sent over HTTPS through Cloudflare to the external Google Colab notebook session configured above. The Colab job and result are held in memory until that session ends.</p>
            <p className="modal-warning">Anyone who obtains the temporary tunnel URL and session token can call that notebook while it is running. Use synthetic or approved data for this prototype.</p>
          </>}
          <div className="modal-actions"><button className="secondary-button" onClick={() => setDisclosureOpen(false)}>Cancel</button><button className="primary-button" onClick={() => { setDisclosureOpen(false); analyzeMutation.mutate(document) }}>{mode === "local" ? "Analyze locally" : "Send process for analysis"} <span>→</span></button></div>
        </section>
      </div>}
    </main>
  )
}
