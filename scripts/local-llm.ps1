<#
.SYNOPSIS
  Start a local OpenAI-compatible Ollama endpoint for the AI Process Architect harness.

.DESCRIPTION
  Checks for Ollama, optionally installs the portable Windows archive into the user
  profile, starts `ollama serve`, waits for the endpoint, and pulls the configured
  model. No administrator rights are required.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/local-llm.ps1

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File scripts/local-llm.ps1 -Model qwen2.5:0.5b -Pull

.EXAMPLE
  bun run llm:start
#>
[CmdletBinding()]
param(
  [string]$Model = "",
  [string]$BaseUrl = "",
  [int]$ContextLength = 8192,
  [switch]$Install,
  [switch]$Pull,
  [switch]$SkipPull,
  [switch]$NoStart
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

if (-not $Model) {
  $Model = if ($env:LLM_MODEL) { $env:LLM_MODEL } else { "qwen2.5-coder:14b" }
}
if (-not $BaseUrl) {
  $BaseUrl = if ($env:LLM_BASE_URL) {
    $env:LLM_BASE_URL -replace "/v1/?$", ""
  } else {
    "http://127.0.0.1:11434"
  }
}
$BaseUrl = $BaseUrl.TrimEnd("/")

function Find-Ollama {
  $command = Get-Command ollama -ErrorAction SilentlyContinue
  if ($command) { return $command.Source }

  $candidates = @(
    (Join-Path $env:LOCALAPPDATA "Programs\Ollama\ollama.exe"),
    (Join-Path $env:LOCALAPPDATA "Programs\ollama\ollama.exe"),
    (Join-Path (Get-Location) ".tools\ollama\ollama.exe")
  )
  foreach ($candidate in $candidates) {
    if (Test-Path $candidate) { return $candidate }
  }
  return $null
}

function Install-Ollama {
  $destination = Join-Path $env:LOCALAPPDATA "Programs\Ollama"
  $archive = Join-Path $env:TEMP "ollama-windows-amd64.zip"
  $temporary = Join-Path $env:TEMP "ollama-extract"
  $url = "https://github.com/ollama/ollama/releases/latest/download/ollama-windows-amd64.zip"

  Write-Host "Downloading the portable Ollama archive..." -ForegroundColor Cyan
  Write-Host "  $url"
  Invoke-WebRequest -Uri $url -OutFile $archive
  Remove-Item $temporary -Recurse -Force -ErrorAction SilentlyContinue
  Expand-Archive -Path $archive -DestinationPath $temporary -Force
  New-Item -ItemType Directory -Force -Path $destination | Out-Null

  $source = Get-ChildItem $temporary -Recurse -Filter "ollama.exe" | Select-Object -First 1
  if (-not $source) { throw "The downloaded archive did not contain ollama.exe." }
  Copy-Item (Join-Path $source.DirectoryName "*") $destination -Recurse -Force
  Remove-Item $archive -Force -ErrorAction SilentlyContinue
  Remove-Item $temporary -Recurse -Force -ErrorAction SilentlyContinue

  $installed = Join-Path $destination "ollama.exe"
  if (-not (Test-Path $installed)) { throw "Ollama installation did not produce $installed." }

  $userPath = [Environment]::GetEnvironmentVariable("Path", "User")
  $parts = @($userPath -split ";" | Where-Object { $_ })
  if (-not ($parts | Where-Object { $_ -eq $destination })) {
    $parts += $destination
    [Environment]::SetEnvironmentVariable("Path", ($parts -join ";"), "User")
  }
  Write-Host "Installed Ollama to $destination" -ForegroundColor Green
  return $installed
}

function Test-Ollama {
  try {
    Invoke-RestMethod -Uri "$BaseUrl/api/tags" -TimeoutSec 2 | Out-Null
    return $true
  } catch {
    return $false
  }
}

function Wait-Ollama {
  param([int]$Seconds = 90)
  for ($i = 0; $i -lt $Seconds; $i++) {
    if (Test-Ollama) { return $true }
    Start-Sleep -Seconds 1
  }
  return $false
}

$ollama = Find-Ollama
if (-not $ollama -and $Install) {
  $ollama = Install-Ollama
}
if (-not $ollama) {
  Write-Host "Ollama was not found." -ForegroundColor Yellow
  Write-Host "Install it with one of these commands from the repository root:"
  Write-Host "  bun run llm:start -- -Install"
  Write-Host "  winget install Ollama.Ollama   (if winget is available)"
  Write-Host "Or install llama.cpp and point the backend at its /v1 endpoint."
  exit 2
}

Write-Host "Using Ollama: $ollama" -ForegroundColor DarkGray

if (-not (Test-Ollama)) {
  if ($NoStart) {
    Write-Host "The endpoint at $BaseUrl is not running and -NoStart was set." -ForegroundColor Yellow
    exit 2
  }

  $env:OLLAMA_CONTEXT_LENGTH = "$ContextLength"
  $uri = [Uri]$BaseUrl
  $env:OLLAMA_HOST = "$($uri.Host):$($uri.Port)"
  Write-Host "Starting ollama serve on $BaseUrl with context $ContextLength..." -ForegroundColor Cyan
  Start-Process -FilePath $ollama -ArgumentList "serve" -WindowStyle Hidden | Out-Null
  if (-not (Wait-Ollama)) {
    throw "Ollama did not become ready at $BaseUrl within 90 seconds."
  }
}

$tags = Invoke-RestMethod -Uri "$BaseUrl/api/tags" -TimeoutSec 10
$names = @($tags.models | ForEach-Object { $_.name })
$modelPresent = $names | Where-Object {
  $_ -eq $Model -or $_ -eq "$($Model):latest" -or $Model -eq "$($_):latest"
}

if (-not $modelPresent -or $Pull) {
  if ($SkipPull) {
    Write-Host "Model $Model is not present; -SkipPull was set." -ForegroundColor Yellow
  } else {
    Write-Host "Pulling model $Model. The first download can take a while..." -ForegroundColor Cyan
    & $ollama pull $Model
    if ($LASTEXITCODE -ne 0) { throw "ollama pull $Model failed." }
  }
}

$gpuMemory = $null
try {
  $gpuMemory = (& nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits 2>$null | Select-Object -First 1)
} catch {
  $gpuMemory = $null
}
if ($gpuMemory -and [int]$gpuMemory -lt 10240 -and $Model -match "14b") {
  Write-Host "Detected ${gpuMemory} MiB GPU memory. A 14B Q4_K_M model will partly run on CPU;" -ForegroundColor Yellow
  Write-Host "expect slower generation. Use -Model qwen2.5:0.5b for a fast smoke test." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "Local LLM endpoint is ready." -ForegroundColor Green
Write-Host "  LLM_BASE_URL=$BaseUrl/v1"
Write-Host "  LLM_MODEL=$Model"
Write-Host ""
Write-Host "Use it in this terminal:"
Write-Host "  `$env:LLM_BASE_URL = `"$BaseUrl/v1`""
Write-Host "  `$env:LLM_MODEL = `"$Model`""
Write-Host "  bun run dev"
Write-Host ""
Write-Host "Run the harness directly:"
Write-Host "  bun run harness -- `"Test data/processes/P001.json`""
