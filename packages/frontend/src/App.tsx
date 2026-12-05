import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { readLanguage, translate, translateError, type Language, type Message } from "./i18n"

import { parseSession, sessionFromHash, type Session } from "./session"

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
}
type AnalysisResult = { summary: string; issues: Issue[]; recommendations: Recommendation[] }
type JobStatus = { job_id: string; status: "pending" | "completed" | "failed"; result?: AnalysisResult; error?: string }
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

export function App() {
  const [language, setLanguage] = useState<Language>(readLanguage)
  const t = (text: string, values?: Message["values"]) => translate(language, text, values)
  const errorText = (message: string) => translateError(language, message)
  const formatNumber = (value: number) => new Intl.NumberFormat(language === "ru" ? "ru-RU" : "en-US", { maximumFractionDigits: 2 }).format(value)
  useEffect(() => {
    window.document.documentElement.lang = language
    window.document.title = translate(language, "Process Architect · Prototype")
    try { localStorage.setItem("process-architect-language", language) } catch { /* Storage may be disabled. */ }
  }, [language])

  const queryClient = useQueryClient()
  const [tunnelUrl, setTunnelUrl] = useState("")
  const [sessionToken, setSessionToken] = useState("")
  const [tokenConfigured, setTokenConfigured] = useState(false)
  const [document, setDocument] = useState<ProcessDocument | null>(null)
  const [process, setProcess] = useState<ProcessModel | null>(null)
  const [overrides, setOverrides] = useState<Overrides>({})
  const [jobId, setJobId] = useState<string | null>(null)
  const [disclosureOpen, setDisclosureOpen] = useState(false)
  const [notice, setNotice] = useState<Message>({ text: "Choose a JSON or BPMN file to begin." })
  const [fileError, setFileError] = useState("")

  const configQuery = useQuery({
    queryKey: ["tunnel-config"],
    refetchInterval: 5000,
    queryFn: () => api<{ tunnelUrl: string; tokenConfigured: boolean }>("/api/ai/config")
  })

  useEffect(() => {
    if (configQuery.data) {
      setTunnelUrl(configQuery.data.tunnelUrl)
      setTokenConfigured(configQuery.data.tokenConfigured)
    }
  }, [configQuery.data])

  const configMutation = useMutation({
    mutationFn: () => api<{ configured: boolean }>("/api/ai/config", {
      method: "PUT",
      body: JSON.stringify({ tunnelUrl: tunnelUrl.trim(), sessionToken: sessionToken.trim() })
    }),
    onSuccess: () => {
      setSessionToken("")
      setTokenConfigured(true)
      setNotice({ text: "Colab session settings saved in backend memory." })
      void queryClient.invalidateQueries({ queryKey: ["tunnel-config"] })
    }
  })

  const [sessionImportError, setSessionImportError] = useState("")
  const saveConnection = async (connection: Session) => {
    setSessionImportError("")
    try {
      await api("/api/ai/config", { method: "PUT", body: JSON.stringify(connection) })
      setTunnelUrl(connection.tunnelUrl)
      setSessionToken("")
      setTokenConfigured(true)
      setNotice({ text: "Connection imported automatically." })
      void queryClient.invalidateQueries({ queryKey: ["tunnel-config"] })
    } catch (error) {
      setSessionImportError(error instanceof Error ? error.message : "Could not import session.")
    }
  }
  const importSessionText = async (text: string) => {
    try { await saveConnection(parseSession(text)) }
    catch (error) { setSessionImportError(error instanceof Error ? error.message : "Could not import session.") }
  }
  useEffect(() => {
    const connect = () => {
      const hash = window.location.hash
      if (!hash.startsWith("#connect=")) return
      // Remove the credential fragment before parsing or any request/logging.
      window.history.replaceState(null, "", window.location.pathname + window.location.search)
      try {
        const connection = sessionFromHash(hash)
        if (connection) void saveConnection(connection)
      } catch (error) { setSessionImportError(error instanceof Error ? error.message : "Could not import session.") }
    }
    connect()
    window.addEventListener("hashchange", connect)
    return () => window.removeEventListener("hashchange", connect)
  }, [queryClient])

  const analyzeMutation = useMutation({
    mutationFn: (input: ProcessDocument) => api<{ job_id: string }>("/api/ai/analyze", {
      method: "POST",
      body: JSON.stringify(input)
    }),
    onSuccess: ({ job_id }) => {
      setJobId(job_id)
      setNotice({ text: "Analysis job {id} submitted. Results are checked every four seconds.", values: { id: job_id } })
    }
  })

  const jobQuery = useQuery({
    queryKey: ["analysis-job", jobId],
    queryFn: () => api<JobStatus>(`/api/ai/status/${encodeURIComponent(jobId!)}`),
    enabled: Boolean(jobId),
    refetchInterval: (query) => query.state.data?.status === "pending" ? 4000 : false
  })

  useEffect(() => {
    if (jobQuery.data?.status === "completed") setNotice({ text: "Analysis completed. Review proposals before applying them to To-Be." })
    if (jobQuery.data?.status === "failed") setNotice({ text: "Analysis failed: {error}", values: { error: jobQuery.data.error ?? "Unknown model error." } })
  }, [jobQuery.data])

  const onFile = async (file?: File) => {
    if (!file) return
    setFileError("")
    setJobId(null)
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
      setNotice({ text: "{file} loaded locally. Nothing is sent until you confirm the disclosure.", values: { file: file.name } })
    } catch (error) {
      setFileError(error instanceof Error ? error.message : "Could not read the file.")
    }
  }

  const result = jobQuery.data?.status === "completed" ? jobQuery.data.result : undefined
  const asIsTotals = useMemo(() => process?.hasJsonMetrics && process.monthly_volume !== undefined && process.hourly_cost_rub !== undefined
    ? getTotals(process.steps, Object.fromEntries(process.steps.map((step) => [step.step_id, { processingMin: step.processing_min ?? 0, waitingMin: step.waiting_min ?? 0 } as Override])), process.monthly_volume, process.hourly_cost_rub)
    : null, [process])
  const toBeTotals = useMemo(() => process?.hasJsonMetrics && process.monthly_volume !== undefined && process.hourly_cost_rub !== undefined
    ? getTotals(process.steps, overrides, process.monthly_volume, process.hourly_cost_rub)
    : null, [process, overrides])

  const updateOverride = (stepId: string, patch: Partial<Override>) => {
    setOverrides((current) => ({ ...current, [stepId]: { ...current[stepId], ...patch } }))
    setNotice({ text: "To-Be assumptions updated for {step}. The As-Is baseline is unchanged.", values: { step: stepId } })
  }

  const applyRecommendation = (recommendation: Recommendation) => {
    const step = process?.steps.find((item) => item.step_id === recommendation.stepId)
    if (!step) return
    updateOverride(step.step_id, {
      technology: recommendation.technology,
      rationale: `${recommendation.methodName}: ${recommendation.rationale}`,
      processingAssumption: recommendation.processingAssumption ?? "",
      waitingAssumption: recommendation.waitingAssumption ?? "",
      humanControl: recommendation.humanControl ?? ""
    })
    setNotice({ text: "Applied {method} to the local To-Be scenario for {step}. Times were not changed.", values: { method: recommendation.methodName, step: step.name } })
  }

  const canSend = Boolean(document && tunnelUrl && (sessionToken.trim() || tokenConfigured) && !analyzeMutation.isPending)

  return (
    <main className="shell">
      <header className="topbar">
        <div className="brand-mark">PA</div>
        <div>
          <div className="eyebrow">{t("AI PROCESS ARCHITECT · PROTOTYPE")}</div>
          <h1>{t("Process improvement, with the evidence in view.")}</h1>
          <p className="subtitle">{t("A throwaway integration prototype for local analysis handoff to an Qwen agent running in Google Colab.")}</p>
        </div>
        <div className="header-controls">
          <label className="language-switch">
            <span>{t("Language")}</span>
            <select aria-label={t("Language")} value={language} onChange={(event) => setLanguage(event.target.value as Language)}>
              <option value="ru">Русский</option>
              <option value="en">English</option>
            </select>
          </label>
          <span className="prototype-badge">{t("Prototype")}</span>
        </div>
      </header>

      <section className="question-banner">
        <span className="banner-dot" />
        <div><strong>{t("Question this prototype tests")}</strong><br />{t("Can an analyst submit an asynchronous AI review through a temporary free tunnel, then apply a recommendation to a separate To-Be scenario without changing As-Is?")}</div>
      </section>

      <div className="layout">
        <section className="main-column">
          <section className="panel process-panel">
            <div className="section-heading">
              <div><div className="eyebrow">{t("01 · INPUT")}</div><h2>{t("Choose a process")}</h2></div>
              <span className={`format-pill ${document ? "active" : ""}`}>{document ? document.format.toUpperCase() : t("No file")}</span>
            </div>
            <p className="muted">{t("The file stays in this browser until you confirm the AI disclosure. JSON uses the supplied MVP fields; BPMN/XML is sent as text for analysis.")}</p>
            <label className="file-drop">
              <input type="file" accept=".json,.bpmn,.xml,application/json,application/xml,text/xml" onChange={(event) => void onFile(event.target.files?.[0])} />
              <span className="upload-icon">↑</span>
              <span><strong>{document ? document.fileName : t("Select JSON or BPMN 2.0 XML")}</strong><small>{t("Max 100,000 characters · try Test data/processes/P001.json")}</small></span>
              <span className="choose-button">{t("Browse")}</span>
            </label>
            {fileError && <p className="error-text">{errorText(fileError)}</p>}
            {process && <div className="process-summary"><strong>{process.name}</strong><span>{process.steps.length} {t("steps · As-Is snapshot kept separate from To-Be")}</span></div>}
            {process && <ol className="step-list">{process.steps.map((step) => <li key={step.step_id}><span className="step-index">{step.step_id}</span><span>{step.name}<small>{step.role ?? t("Task")} · {t(step.automation_policy ?? "allow")}</small></span></li>)}</ol>}
          </section>

          <section className="panel result-panel">
            <div className="section-heading">
              <div><div className="eyebrow">{t("02 · ANALYSIS")}</div><h2>{t("AI findings")}</h2></div>
              <span className={`job-pill ${jobQuery.data?.status ?? "idle"}`}>{t(jobQuery.data?.status ?? (analyzeMutation.isPending ? "submitting" : "idle"))}</span>
            </div>
            {!result && !jobQuery.isFetching && !jobQuery.isError && jobQuery.data?.status !== "failed" && <div className="empty-state"><div className="empty-symbol">✳</div><strong>{t("Findings will appear here")}</strong><span>{t("Save a Colab session, choose a process, then run the disclosed AI analysis.")}</span></div>}
            {jobQuery.data?.status === "pending" && <div className="pending-state"><span className="spinner" /><div><strong>{t("Qwen is reviewing the process")}</strong><span>{t("The model is loaded before the tunnel starts. The analysis is running.")}</span></div></div>}
            {jobQuery.isError && <div className="error-box"><strong>{t("Could not reach the Colab session.")}</strong><span>{errorText(jobQuery.error.message ?? "Unknown model error.")}</span><small>{t("Confirm the notebook cell is still running and update the URL if the session restarted.")}</small></div>}
            {jobQuery.data?.status === "failed" && <div className="error-box"><strong>{t("The AI job failed.")}</strong><span>{errorText(jobQuery.data.error ?? "Unknown model error.")}</span><small>{t("Local process data and the To-Be scenario are still available.")}</small></div>}
            {result && <>
              <div className="analysis-summary"><span className="summary-icon">✦</span><p>{result.summary}</p></div>
              <h3 className="subhead">{t("Process signals")}<span>{result.issues.length}</span></h3>
              {result.issues.length === 0 && <p className="muted">{t("No material issues were returned for this process.")}</p>}
              <div className="issue-list">{result.issues.map((issue) => <article className="issue-card" key={issue.id}>
                <div className="issue-top"><span className={`severity ${issue.severity}`}>{t(issue.severity)}</span><span className="issue-step">{issue.stepId ?? t("Process-wide")}</span></div>
                <h3>{issue.title}</h3><p>{issue.signal}</p><small>{t("Observed:")} {issue.evidence}</small>
              </article>)}</div>
              <h3 className="subhead">{t("Improvement proposals")}<span>{result.recommendations.length}</span></h3>
              {result.recommendations.length === 0 && <p className="muted">{t("No change is a valid outcome when the available evidence does not justify a proposal.")}</p>}
              <div className="recommendation-list">{result.recommendations.map((recommendation) => {
                const step = process?.steps.find((item) => item.step_id === recommendation.stepId)
                const violatesPolicy = step?.automation_policy === "manual_only" && !["manual", "none"].includes(recommendation.technology)
                const missingHumanControl = step?.automation_policy === "human_review" && recommendation.technology !== "manual" && recommendation.technology !== "none" && !recommendation.humanControl
                return <article className="recommendation-card" key={recommendation.id}>
                  <div className="rec-heading"><span className="rec-icon">↗</span><div><span className="eyebrow">{recommendation.methodName}</span><h3>{step?.name ?? recommendation.stepId}</h3></div><span className="technology-tag">{t(technologies.find((item) => item.value === recommendation.technology)?.label ?? recommendation.technology)}</span></div>
                  <p>{recommendation.rationale}</p>
                  <div className="rec-meta"><strong>{t("Limit")}</strong><span>{recommendation.limitation}</span></div>
                  {recommendation.humanControl && <div className="rec-meta"><strong>{t("Human control")}</strong><span>{recommendation.humanControl}</span></div>}
                  {violatesPolicy && <p className="error-text">{t("This conflicts with the step’s manual_only policy and cannot be applied.")}</p>}
                  {missingHumanControl && <p className="error-text">{t("Add a concrete human check before applying this human_review recommendation.")}</p>}
                  <button className="apply-button" disabled={!step || violatesPolicy || missingHumanControl} onClick={() => applyRecommendation(recommendation)}>
                    {overrides[recommendation.stepId]?.technology === recommendation.technology && overrides[recommendation.stepId]?.rationale.startsWith(recommendation.methodName) ? t("Applied to To-Be") : t("Apply to To-Be")}
                  </button>
                </article>
              })}</div>
            </>}
          </section>
        </section>

        <aside className="side-column">
          <section className="panel connection-panel">
            <div className="section-heading"><div><div className="eyebrow">{t("COLAB SESSION")}</div><h2>{t("AI connection")}</h2></div><span className={`connection-indicator ${tunnelUrl && (sessionToken.trim() || tokenConfigured) ? "configured" : ""}`} /></div>
            <p className="muted">{t("Use Connect site in Colab, or paste the session JSON below. No separate Save click is needed.")}</p>
            <label className="field-label" htmlFor="session-json">{t("Session JSON")}</label>
            <textarea id="session-json" className="text-input" rows={2} placeholder={t("Paste JSON from Colab here")}
              onPaste={(event) => { event.preventDefault(); void importSessionText(event.clipboardData.getData("text")) }} />
            <label className="field-label">{t("Or import session file")}
              <input type="file" accept=".json,application/json" onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ""
                if (file) {
                  if (file.size > 16000) { setSessionImportError("Session data is too large."); return }
                  void file.text().then(importSessionText).catch(() => setSessionImportError("Could not import session."))
                }
              }} />
            </label>
            {sessionImportError && <p className="error-text" role="alert">{errorText(sessionImportError)}</p>}
            <label className="field-label" htmlFor="tunnel-url">{t("Quick Tunnel URL")}</label>
            <input id="tunnel-url" className="text-input" placeholder="https://words.trycloudflare.com" value={tunnelUrl} onChange={(event) => setTunnelUrl(event.target.value)} />
            <label className="field-label" htmlFor="session-token">{t("One-session token")}</label>
            <input id="session-token" className="text-input" type="password" placeholder={tokenConfigured ? t("Using backend environment token") : t("Paste token printed by Colab")} value={sessionToken} onChange={(event) => setSessionToken(event.target.value)} />
            <button className="secondary-button full" onClick={() => configMutation.mutate()} disabled={configMutation.isPending || !tunnelUrl.trim()}>{configMutation.isPending ? t("Saving…") : t("Save session")}</button>
            {configMutation.isError && <p className="error-text">{errorText(configMutation.error.message ?? "Unknown model error.")}</p>}
            {configMutation.isSuccess && <p className="success-text">{t("Session settings saved in memory.")}</p>}
            <div className="connection-note"><span>i</span><p>{t("Colab prints a new URL and token each session. Keep its notebook cell running while you analyze.")}</p></div>
          </section>

          <section className="panel action-panel">
            <div className="eyebrow">{t("READY WHEN YOU ARE")}</div>
            <h2>{t("Run AI analysis")}</h2>
            <p className="muted">{t("A background job starts in Colab. This app checks status every four seconds.")}</p>
            <button className="primary-button full" disabled={!canSend} onClick={() => setDisclosureOpen(true)}>
              {analyzeMutation.isPending ? "Submitting…" : t("Review disclosure & analyze")}<span>→</span>
            </button>
            {analyzeMutation.isError && <p className="error-text">{errorText(analyzeMutation.error.message ?? "Unknown model error.")}</p>}
            <div className="current-state"><div className="state-header"><span className="state-live" />{t("Current state")}</div><p>{t(notice.text, notice.values)}</p>{jobId && <small>{t("Job ID ·")}{jobId}</small>}</div>
          </section>

          {process && <section className="panel tobe-panel">
            <div className="section-heading"><div><div className="eyebrow">{t("03 · SCENARIO")}</div><h2>{t("To-Be simulation")}</h2></div><span className="format-pill active">{t("Editable")}</span></div>
            <p className="muted">{t("Applied proposals change this separate scenario. The uploaded As-Is snapshot remains untouched.")}</p>
            <div className="override-list">{process.steps.map((step) => {
              const value = overrides[step.step_id]
              const choices = step.automation_policy === "manual_only" ? technologies.filter((item) => item.value === "manual" || item.value === "none") : technologies
              return <article className="override-row" key={step.step_id}>
                <div className="override-title"><strong>{step.name}</strong><small>{step.step_id} · {t(step.automation_policy ?? "allow")}</small></div>
                <label className="field-label">{t("Technology")}</label>
                <select className="text-input" value={value.technology} onChange={(event) => updateOverride(step.step_id, { technology: event.target.value as Technology })}>
                  {choices.map((item) => <option value={item.value} key={item.value}>{t(item.label)}</option>)}
                </select>
                <div className="time-fields">
                  <label><span>{t("Active min")}</span><input type="number" min="0" step="0.1" value={value.processingMin ?? ""} placeholder="—" onChange={(event) => updateOverride(step.step_id, { processingMin: event.target.value === "" ? null : Number(event.target.value) })} /></label>
                  <label><span>{t("Waiting min")}</span><input type="number" min="0" step="0.1" value={value.waitingMin ?? ""} placeholder="—" onChange={(event) => updateOverride(step.step_id, { waitingMin: event.target.value === "" ? null : Number(event.target.value) })} /></label>
                </div>
                <label className="field-label">{t("Effect assumption (active time)")}</label>
                <input className="text-input" value={value.processingAssumption} onChange={(event) => updateOverride(step.step_id, { processingAssumption: event.target.value })} placeholder={t("Why would active time change?")} />
                <label className="field-label">{t("Effect assumption (waiting time)")}</label>
                <input className="text-input" value={value.waitingAssumption} onChange={(event) => updateOverride(step.step_id, { waitingAssumption: event.target.value })} placeholder={t("Why would queue time change?")} />
                {step.automation_policy === "human_review" && value.technology !== "manual" && value.technology !== "none" && <>
                  <label className="field-label">{t("Required human check")}</label>
                  <input className="text-input" value={value.humanControl} onChange={(event) => updateOverride(step.step_id, { humanControl: event.target.value })} placeholder={t("Who checks or confirms the result?")} />
                </>}
                {value.humanControl && <div className="human-control"><strong>{t("Human control")}</strong><span>{value.humanControl}</span></div>}
                <div className="override-rationale">{t(value.rationale)}</div>
              </article>
            })}</div>
            {asIsTotals && toBeTotals ? <>
              <div className="metric-title">{t("As-Is vs To-Be · expected linear totals")}</div>
              <div className="metrics-table">
                <div className="metric-head"><span>{t("Metric")}</span><span>As-Is</span><span>To-Be</span></div>
                {[["Active min", asIsTotals.active, toBeTotals.active], ["Waiting min", asIsTotals.waiting, toBeTotals.waiting], ["Cycle min", asIsTotals.cycle, toBeTotals.cycle], ["Labor hours / mo", asIsTotals.monthlyHours, toBeTotals.monthlyHours], ["Labor cost / mo", asIsTotals.monthlyCost, toBeTotals.monthlyCost]].map(([label, before, after]) => <div className="metric-row" key={String(label)}><span>{t(String(label))}</span><strong>{formatNumber(Number(before))}</strong><strong>{formatNumber(Number(after))}</strong></div>)}
              </div>
              <p className="formula-note">{t("Cycle = active + waiting. Monthly labor hours = volume × active / 60; cost = hours × hourly rate. Error rate is diagnostic only. Numeric changes are editable hypotheses.")}</p>
            </> : <div className="formula-note">{t("This BPMN file has no timing fields for the supplied KPI formulas. Technology choices are kept in the To-Be draft; import a JSON process with timing values to see the linear calculator.")}</div>}
          </section>}
        </aside>
      </div>

      <footer>{t("Prototype path · local TypeScript app → Cloudflare Quick Tunnel → Google Colab · no results are persisted")}</footer>

      {disclosureOpen && document && <div className="modal-backdrop" role="presentation">
        <section className="disclosure-modal" role="dialog" aria-modal="true" aria-labelledby="disclosure-title">
          <div className="modal-icon">!</div>
          <div className="eyebrow">{t("EXTERNAL AI ANALYSIS")}</div>
          <h2 id="disclosure-title">{t("This process will leave your local app.")}</h2>
          <p>{t("The complete contents of")} <strong>{document.fileName}</strong> {t("will be sent over HTTPS through Cloudflare to the external Google Colab notebook session configured above. The Colab job and result are held in memory until that session ends.")}</p>
          <p className="modal-warning">{t("Anyone who obtains the temporary tunnel URL and session token can call that notebook while it is running. Use synthetic or approved data for this prototype.")}</p>
          <div className="modal-actions"><button className="secondary-button" onClick={() => setDisclosureOpen(false)}>{t("Cancel")}</button><button className="primary-button" onClick={() => { setDisclosureOpen(false); analyzeMutation.mutate(document) }}>{t("Send process for analysis")}<span>→</span></button></div>
        </section>
      </div>}
    </main>
  )
}
