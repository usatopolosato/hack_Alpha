#!/usr/bin/env bash
set -euo pipefail

MODEL="${LLM_MODEL:-qwen2.5-coder:14b}"
BASE_URL="${LLM_BASE_URL:-http://127.0.0.1:11434}"
BASE_URL="${BASE_URL%/v1}"
BASE_URL="${BASE_URL%/}"
CONTEXT_LENGTH="${OLLAMA_CONTEXT_LENGTH:-8192}"

if ! command -v ollama >/dev/null 2>&1; then
  echo "Ollama was not found. Install it from https://ollama.com/download" >&2
  echo "or start llama.cpp and set LLM_BASE_URL to its /v1 endpoint." >&2
  exit 2
fi

if ! curl -fsS "$BASE_URL/api/tags" >/dev/null 2>&1; then
  echo "Starting ollama serve on $BASE_URL with context $CONTEXT_LENGTH..."
  OLLAMA_CONTEXT_LENGTH="$CONTEXT_LENGTH" nohup ollama serve >/tmp/ai-process-architect-ollama.log 2>&1 &
  for _ in $(seq 1 90); do
    if curl -fsS "$BASE_URL/api/tags" >/dev/null 2>&1; then break; fi
    sleep 1
  done
  if ! curl -fsS "$BASE_URL/api/tags" >/dev/null 2>&1; then
    echo "Ollama did not become ready at $BASE_URL." >&2
    exit 1
  fi
fi

if ! ollama list | awk '{print $1}' | grep -qx "$MODEL"; then
  echo "Pulling model $MODEL. The first download can take a while..."
  ollama pull "$MODEL"
fi

echo
echo "Local LLM endpoint is ready."
echo "  export LLM_BASE_URL=\"$BASE_URL/v1\""
echo "  export LLM_MODEL=\"$MODEL\""
echo "  bun run dev"
