---
"@recursica/knowledge": minor
---

CircleChat host kit: a cluster model's reply carries Ollama's own timings. LiteLLM's Ollama chat transform keeps Ollama's token counts and drops its timings. `gateway/start-litellm.py` now wraps that transform before LiteLLM starts, so the reply's `usage` gets `prompt_eval_duration`, `eval_duration` and `load_duration`, in nanoseconds, from Ollama's `/api/chat` reply. A caller that reads those fields, such as a harness's model client, can then show the server's own time. The token counts and every other field of the reply stay as LiteLLM makes them.

Only a model on Ollama's own chat API gets the timings: a model with `context_length` in site.json, which LiteLLM reaches as `ollama_chat/<model>`. A streamed reply and a model on Ollama's OpenAI-compatible API carry no timings. LiteLLM now runs inside the script's own process, through LiteLLM's own `litellm` command, so the wrap holds. When LiteLLM's code differs from what the wrap expects, as a newer image might, the script writes one line to stderr and starts LiteLLM as before.

The change takes effect when the gateway's LiteLLM container restarts on the new `start-litellm.py`.
