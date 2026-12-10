# The kit for the Recursica agents' cluster

A client's IT team installs the platform with `circlechat/INSTALL.md`. This README holds the details each part of the kit needs.

The kit runs the cluster around the Recursica agents, on Linux or macOS, on one computer or many:

- the model gateway, which holds every cloud key
- the job runners, which run port jobs
- Kev, and the app preview
- the scripts and jobs of the RecursicaChat 2.0 server, where the agents run
- the cluster's security services, and the update job

**The kit's folder keeps its old name, `circlechat/`.** The kit once ran CircleChat 1.x, a chat server, and no longer does. "CircleChat 1.x is gone" says what changed.

## What is yours, and what is the repo's

Nothing about a deployment lives in this repository. The stack's folder on the control machine,
`$CC_DIR`, holds all of it, outside any repo. `$CC_DIR` is `~/recursica-stack`, or `~/circlechat` on a
computer that a person has not moved yet ("Moving a computer off CircleChat 1.x's names"):

| File                     | Holds                                                                                                                 | Example                        |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `$CC_DIR/site.json`      | Machines, how to reach them, what each runs, model routes, cloud keys' names, the app                                 | `circlechat/site.example.json` |
| `$CC_DIR/.env`           | Secrets other than cloud keys, such as `KEV_ENGINE_KEY` and `SLACK_BOT_TOKEN`                                         | —                              |
| `$CC_DIR/model-keys.env` | The cloud model keys, as `MODEL_KEY_<NAME>` lines. Root owns the file on Linux. Only the model gateway reads the file | —                              |

Each agent on the RecursicaChat 2.0 server gets a gateway key of its own from `rc-sync.sh`. No agent holds a cloud key.
Each extra machine keeps the secrets its services need in `~/.recursica-node.env`.

## Machines

`site.json` lists every machine as a **node**, as many as you have. Exactly one is the
**control** node: it runs the model gateway, the app preview and the RecursicaChat 2.0 server's jobs. Any node can
serve models and a Kev-engine. `address` is how the control machine's containers reach it: a
Tailscale or other VPN address, or `host.docker.internal` for the control machine itself.

**Routes** are the names agents ask for. Each maps to an ordered list of the cluster's models
(`<node>/<server id>/<model id>`); the gateway tries them in order, so put the fallback last. A cloud model
never joins a route: cloud models come from `model_keys`, as "Cloud models and the model gateway" describes. Kev-engines are tried best-first by `priority`, and Kev moves on by itself when one
is unreachable. Add a machine by adding a node and rerunning `setup-host.sh`.

**A rerun restarts only the services that change.** `setup-host.sh`, `setup-node.sh` and `install-cluster.sh` rewrite each service's systemd unit or launchd plist. A running service restarts when the service's command or settings change, such as a new `--host`. A change to a settings file, such as the secrets file, restarts the service too. A new kit release restarts each service that runs the kit's code: jobd, the token service and the cluster agent. Every other service keeps running. Each rerun prints `<service> changed: restarted` or `<service> is running and unchanged`. A change to a unit's description alone, such as `(agent cluster kit)`, reloads systemd and restarts no service.

**A Kev engine never stops on its own, so `setup-node.sh` holds a Kev engine's restart for a person.** A Kev engine is the service named `kev-engine`, or `kev-engine-<name>`. When a running engine's unit would change, such as a new command or a changed secrets file, `setup-node.sh` writes nothing and restarts nothing. The engine keeps running with the old unit. The setup prints one line, `Held for a person: ...`, with what would change and the command that applies the change. The hold covers a run by hand and the update job's run. To restart the engine with the change, run the setup with `KIT_RESTART_KEV=1`, as the owner, when the engine is idle:

```bash
KIT_RESTART_KEV=1 ~/recursica-knowledge/circlechat/setup-node.sh <node name>
```

On a Mac, an admin runs `sudo KIT_RESTART_KEV=1 /opt/recursica-kit/current/circlechat/setup-node.sh <node name>` instead, as "Install, in order" describes. The setup's line and the update job's post name that command.

- The engine stops while the engine loads the model again.
- The update job runs the setup with `KIT_HOLD_NETWORK=1`, which ignores `KIT_RESTART_KEV`, so the job never restarts a Kev engine.
- An engine with no unit yet, or an engine that doesn't run, installs and starts as any other service.
- The cluster's channel hears once about each held change, as "Kit services after an update" describes.

### Kev engines

**A Kev engine runs from a copy of the Kev code that root owns, at a pinned commit, never from a person's checkout.** The engine's `kev` block in `site.json` pins the code, the model and the SHA-256 of each model file. The kit picks the folder and builds the command:

```json
{
  "name": "kev-engine",
  "kev": {
    "code": { "repo": "https://github.com/example/kev", "commit": "<40 hex>" },
    "model": "example/kev-small@<40 hex>",
    "weights": {
      "example/kev-small@<40 hex>": {
        "adapter_model.safetensors": "<64 hex>",
        "head.pt": "<64 hex>"
      },
      "example/base@<40 hex>": { "model.safetensors": "<64 hex>" }
    }
  },
  "args": "--port 8009 --host 127.0.0.1",
  "env": { "KEV_FUSED": "0", "KEV_CUDA_GRAPHS": "0" },
  "secret_env": ["KEV_API_KEY"]
}
```

- `kev.code`: the Kev code's repo and a full commit id. A branch or a tag is refused.
- `kev.model`: the model the engine serves, as `org/name@<commit>`, which must be one of `kev.weights`.
- `kev.weights`: each model the engine loads, the engine's model and the base model, each with the SHA-256 of each file in the model's snapshot. `tools/quick-qa-analyst-kev/ENGINE.md` says how to read the values.
- `args`: the engine's other arguments, with `--port`. The kit adds `--run <kev.model>`. A `kev-engine` service's port is the node's `kev.port`.
- `env`: may set `HF_HOME`, the Hugging Face folder of the account that runs the engine. The kit sets `HF_HUB_CACHE`, `HF_HUB_OFFLINE` and `TRANSFORMERS_OFFLINE`, so `env` may not.
- A Kev engine has no `dir` and no `command`. The config check refuses either, and refuses an engine with no `kev` block.

**`setup-node.sh` gets each Kev engine ready before the engine's unit is installed, on macOS and on Linux alike:**

1. **The copy.** The copy lives in `/opt/recursica-kev/<commit>`: the checkout in `src/`, uv's own Python in `python/` and the packages from the repo's `uv.lock` in `venv/`. A good copy is left alone: the copy belongs to root, no group or other account can write in the copy, the checkout's HEAD is the commit, and `git status --porcelain` is empty. Otherwise the setup builds the copy again, as the person, at the copy's final path: `git clone`, the commit checked out, `uv sync --frozen --extra serve`, then `sudo chown -R root` and no group or other write. The build needs `uv` on the person's PATH, or in `~/.local/bin` or `/opt/homebrew/bin`. The engine runs `venv/bin/python -m kev.serve`, never uv.
2. **The model files.** The setup checks each file in `kev.weights` in the Hugging Face cache of the account that runs the engine, `$HF_HOME/hub` or `~/.cache/huggingface/hub`. Missing files are downloaded first, with the copy's Python. A missing file or a wrong SHA-256 refuses the engine: one line per file, with the SHA-256 expected and found.
3. **Offline.** The setup checks that each model resolves from the cache with `HF_HUB_OFFLINE=1`, with no model loaded. The engine's unit always runs with `HF_HUB_OFFLINE=1`, so the engine never contacts Hugging Face.

A refused engine's unit stays as it was, and the setup exits nonzero after the other services. Hashing the files reads about 9 GB for kev-4b and its base model, about a minute on a fast disk. The update job runs `setup-node.sh` only after a kit change to a file the setup reads, so the hashing runs then, and at each run by hand. The same check runs alone, as the account that runs the engine, and changes nothing:

```bash
node ~/recursica-knowledge/circlechat/kit/kev-engine.mjs check ~/recursica-stack/site.json machine-2
```

The check prints `ok`, `mismatch` or `missing` for each file, and exits nonzero on any problem.

- **The update job builds nothing and downloads nothing.** The job runs the setup with `KIT_HOLD_NETWORK=1`. A missing copy or missing model files then print `Held for a person: ...` with the command to run by hand, the engine's unit stays as it was, and the run passes. The job still checks the copy and the SHA-256 of each file, and a wrong file fails the run.
- **A new commit is a new copy and a new command.** A running engine's restart then waits for a person, as for any other change to the unit. The copy of the old commit stays in `/opt/recursica-kev`. Remove an old copy by hand once no engine runs from it: `sudo rm -rf /opt/recursica-kev/<old commit>`.
- **The setup never changes a person's own checkout of Kev,** such as `~/kev`.

### Model servers

**A computer can run more than one model server.** List each server under the node's `servers`, with the models the server serves. The kit supports two kinds of server:

- `ollama`: Ollama, on a Mac or a PC. One Ollama server can serve several models. The kit installs and runs Ollama on a Mac control computer and on a Linux helper computer, as "Ollama on a Linux helper computer" describes.
- `mlx-lm`: mlx-lm's OpenAI-compatible server, `mlx_lm.server`, on a Mac only. An mlx-lm server serves one model, so run one server, on its own port, for each model. Start each one from the node's `services`, as `site.example.json` shows.

```json
"model_memory_gb": 96,
"servers": [
  { "id": "ollama", "kind": "ollama", "port": 11434,
    "models": [{ "id": "large-local", "model": "your-large-model", "memory_gb": 40 }] },
  { "id": "mlx", "kind": "mlx-lm", "port": 8081,
    "models": [{ "id": "large-mlx", "model": "your-org/your-large-model-mlx", "memory_gb": 40 }] }
]
```

- `model`: the name the server knows the model by. For mlx-lm, use the same name as the server's `--model`.
- `memory_gb`: the memory the model needs, in GB.
- `model_memory_gb`: the memory the computer gives its models. On a Mac, that is unified memory, less what macOS and other work need. On a PC, that is the GPU's memory.

**An Ollama server the kit runs can set five of Ollama's own settings.** The kit runs Ollama on a Mac control computer and on a Linux helper computer. The kit's Ollama service runs with each setting the server sets. A setting left out keeps Ollama's default.

| Setting in `site.json` | Ollama's setting           | What the setting sets                                                                       |
| ---------------------- | -------------------------- | ------------------------------------------------------------------------------------------- |
| `context_length`       | `OLLAMA_CONTEXT_LENGTH`    | The context length, in tokens, for each request                                             |
| `parallel`             | `OLLAMA_NUM_PARALLEL`      | The requests each model answers at once                                                     |
| `keep_alive`           | `OLLAMA_KEEP_ALIVE`        | How long a model stays loaded: `"-1"` keeps each model loaded, or a time, such as `"30m"`   |
| `kv_cache_type`        | `OLLAMA_KV_CACHE_TYPE`     | The working memory's number format: `"f16"`, or `"q8_0"` or `"q4_0"` to compress the memory |
| `max_loaded_models`    | `OLLAMA_MAX_LOADED_MODELS` | The models loaded at one time                                                               |

A compressed working memory, `"q8_0"` or `"q4_0"`, needs Ollama's flash attention. The kit then turns on `OLLAMA_FLASH_ATTENTION` too.

**Ollama's cloud features stay off on every Ollama server the kit runs.** With cloud on, a cloud model or a web search sends the prompt to ollama.com. The kit's Ollama service runs with `OLLAMA_NO_CLOUD=1`, on a Mac control computer and on a Linux helper computer. No setting in `site.json` turns cloud on. After the service starts, the setup asks the server for the server's cloud status, at Ollama's `/api/status`, and prints the answer (`kit/lib.sh`, `ollama_cloud_check`). The setup stops when the server has cloud on, gives no answer, or answers without a cloud status. The check asks up to 30 times, 2 seconds apart, while the server starts.

```json
{
  "id": "ollama",
  "kind": "ollama",
  "port": 11434,
  "context_length": 131072,
  "parallel": 4,
  "keep_alive": "-1",
  "models": [
    { "id": "large-local", "model": "your-large-model", "memory_gb": 96 }
  ]
}
```

Each request that runs at once holds a context of its own in memory. Count the context in the model's `memory_gb`.

**A model on an Ollama server can set its own `context_length` and `keep_alive`.** Each one overrides the server's setting of the same name, for that model alone. So a large model can stay loaded, while a model used now and then loads on its first request and unloads when idle:

```json
{
  "id": "ollama",
  "kind": "ollama",
  "port": 11434,
  "context_length": 131072,
  "parallel": 4,
  "keep_alive": "-1",
  "models": [
    { "id": "large-local", "model": "your-large-model", "memory_gb": 84 },
    {
      "id": "coder-local",
      "model": "your-coder-model",
      "memory_gb": 40,
      "context_length": 65536,
      "keep_alive": "10m"
    }
  ]
}
```

- `context_length`: the context length, in tokens, for each request to the model.
- `keep_alive`: how long the model stays loaded after its last request. `"-1"` keeps the model loaded, and `"0"` unloads the model after each answer. Or give a time, such as `"10m"`, or a number of seconds, such as `600`.

A model that sets neither keeps the server's settings, as before. The first request after a model unloads waits while Ollama loads the model.

**A model on an Ollama server can pin its weights with `digest`.** Ollama names a model by name and tag only, and a tag can move to other weights when the model is pulled again. So the kit checks the pin instead: before the gateway starts, `setup-host.sh` asks each Ollama server with a pinned model for its models (`kit/ollama-digests.mjs`, Ollama's `/api/tags`). The setup stops, with the gateway unchanged, when a pinned model is missing, has another digest, or its server doesn't answer. The kit never pulls or deletes a model for the pin.

```json
{
  "id": "coder-local",
  "model": "your-coder-model:24b-q4_K_M",
  "digest": "sha256:<the model's 64 hex digits>",
  "memory_gb": 40
}
```

- `digest`: `sha256:` and the model's 64 hex digits. `ollama list` shows the first 12; Ollama's `/api/tags` lists all 64. Name the model by its most exact tag.

**Ollama takes these settings with each request, so the gateway sends them with every request for the model.** The gateway's LiteLLM sends a model with `keep_alive` alone to Ollama's OpenAI-compatible API, `/v1`, as before, with `keep_alive` in each request. That API takes no context length. So a model with `context_length` goes to Ollama's own chat API, `/api/chat`, which takes both settings. LiteLLM leaves out any request setting that API lacks, instead of refusing the request. Every other model keeps the OpenAI-compatible API.

**Only site.json loads, unloads or resizes a model.** The gateway drops a caller's own `keep_alive`, `num_ctx` and Ollama's other load options (`gateway/router.mjs`, `LOAD_SETTINGS`). It drops them at the top of the request, inside the request's `options`, and inside its `extra_body`. Then LiteLLM adds site.json's values. So no agent or job can unload the model the cluster keeps loaded, or load a model with another context length. Other settings, such as `temperature`, pass through. The spend log lists what it dropped in `dropped`.

**A model that can't think says `"thinking": false`.** Ollama refuses a request to think for a model that can't, with `"<model>" does not support thinking`. That covers OpenAI's `reasoning_effort` and `reasoning`, Ollama's `think`, and Anthropic's `thinking`, on Ollama's OpenAI-compatible chat API and on `/api/chat` alike. So the gateway drops those settings from a request for a route with such a model, at the top of the request and inside its `extra_body` (`gateway/router.mjs`, `REASONING_SETTINGS`), and the spend log lists them in `dropped`. A route whose models think, and a request that goes to a cloud model, keep them. Set it on a model of any server; `ollama show <model>` lists `thinking` under Capabilities for a model that thinks:

```json
{
  "id": "coder-local",
  "model": "qwen3-coder:30b",
  "memory_gb": 72,
  "thinking": false
}
```

**`parallel` stays a server setting.** Ollama sets the requests each model answers at once for the whole server. A model with its own `context_length` holds that context for each of the server's `parallel` requests. Count both in the model's `memory_gb`.

**A model's `slots` split the model's slots between agents.** The gateway holds each agent to its share. Set `slots` on a model of any server, with each agent's share:

```json
{
  "id": "large-local",
  "model": "your-large-model",
  "memory_gb": 84,
  "slots": { "barb": 3, "betty": 1 }
}
```

- A share counts the requests the agent has in flight on the model at once. Each request counts on its route's first cluster model.
- A request whose agent already has its share in flight waits at the gateway, oldest first. The request goes when one of the agent's requests on the model ends.
- A request that waits for its share longer than 10 minutes in all gets 429, with a `Retry-After` of 60 seconds. The error names the share, the share's slots and the request's place in the share's queue. The spend log gets a line with `failure: "share_wait"`. The bound is `SHARE_WAIT_MS` in `gateway/router.mjs`. The queue refuses no request at once, so an agent's requests keep their order.
- An agent that `slots` leaves out goes at once, as before. A model without `slots` holds no request.
- A name in `slots` is an agent in `agents`, or a program in `recursicachat.services` with a `gateway` block. An agent's share covers the agent's own gateway handle, the agent's `rc-<agent>` handle on RecursicaChat 2.0, and the `svc-<name>` handle of each program that drives that one agent alone. A program named in `slots` uses its own share instead, on every model. A program that drives several agents uses no agent's share.
- The wait for a share is part of the spend log's `gateway_wait_ms`, and `slots` on the log line names the share ("The spend log"). The wait counts inside a task's wait for the cluster. A caller that hangs up leaves the queue.
- The config check refuses a share that is not a whole number above 0, and a name that is neither an agent nor a program with a `gateway` block. When the server sets `parallel`, the shares together must not pass `parallel`. An mlx-lm server has one slot.

The gateway reads `slots` from `gateway.json` when the gateway starts. A change to `slots` takes effect when `setup-host.sh` next recreates the gateway. A recreated gateway drops the requests in flight, so recreate the gateway between model runs.

**Every listed model counts in the memory check, so agents can use several models at once.** The config check refuses a `site.json` whose models need more than a computer's `model_memory_gb`. The message names each model and the memory the model needs. A model that unloads when idle still counts. Each time the model loads, the model needs its memory beside the models that stay loaded. Without that room, Ollama unloads another idle model to make room, even a model set to stay loaded.

**By default, Ollama keeps up to 3 models loaded for each GPU, so 3 on a Mac.** A server without `max_loaded_models` lets the large model and two models that load on demand run together. With `max_loaded_models` at 1, each model that loads on demand unloads the large model.

**An Ollama server with `max_loaded_models` keeps only that many models loaded.** For such a server, the config check counts only the server's largest `max_loaded_models` models. For example, a server lists two models of 5 GB and 3 GB, with `max_loaded_models` at 1. The check counts 5 GB for the server. Ollama unloads one model to load the other, so the first request to the other model waits for the load.

**Name a model as `<node>/<server id>/<model id>`,** such as `machine-2/mlx/large-mlx`, in a route or in an agent's routes. Pull or download each model on its server first: the kit does not.

### Ollama on a Linux helper computer

**`setup-node.sh` installs and runs Ollama on a Linux helper computer** that has a server of kind `ollama` in site.json. A helper computer is a node without `"control": true`. The kit runs one Ollama server on each helper.

```json
{
  "name": "machine-3",
  "os": "linux",
  "address": "100.64.0.9",
  "model_memory_gb": 6,
  "servers": [
    {
      "id": "ollama",
      "kind": "ollama",
      "port": 11434,
      "listen": "127.0.0.1",
      "context_length": 8192,
      "parallel": 2,
      "keep_alive": "-1",
      "kv_cache_type": "q8_0",
      "max_loaded_models": 1,
      "models": [{ "id": "judge-small", "model": "qwen3:4b", "memory_gb": 5 }]
    }
  ]
}
```

`listen` is the address the server listens on. The setting takes one of two values:

- `"127.0.0.1"`, for a trial on the computer itself. The control computer's gateway can't reach the server. So the gateway gets no entry for the server's models, and the config check refuses a route or an agent that names one of the models.
- The computer's address in site.json, such as its Tailscale address, once the gateway uses the server. Without `listen`, the server listens on the computer's address.

Each firewall on the computer already refuses every source outside Tailscale. Ollama's API can download and delete models. In the tailnet's policy file, let only the control computer reach the server's port.

`setup-node.sh` takes four steps for the server, in `kit/setup-ollama.sh`:

1. **The pinned release.** The script downloads Ollama's Linux archive, version 0.40.15. The script checks the archive's SHA-256 against the hash pinned in `kit/ollama.mjs` before unpacking the archive. A different hash stops the script, and nothing is installed. The release goes to `/opt/recursica-ollama/<version>`, owned by root. Version 0.40.15 supports NVIDIA's GeForce RTX 50 series (Blackwell) with driver 550 or newer.
2. **The account.** A system account, `recursica-ollama`, has no login shell. The account owns `/var/lib/recursica-ollama`, mode 700, which holds the models. No other account can write there. On a computer with the `video` or `render` group, the account joins the group, so the account can use the GPU.
3. **The service.** The systemd service `recursica-ollama` runs `ollama serve` as the account, on `listen` and the port, with the server's settings and with cloud off. The service can write only to the account's folder. Once the server answers, the script checks that the server has cloud off, as "Model servers" describes.
4. **The models.** The script pulls each model the server lists, when the server lacks the model. The script removes no model, including a model site.json no longer lists.

**The script stops, and changes nothing, beside another Ollama.** Another Ollama is an `ollama.service` from Ollama's own installer, or another program on the server's port. The message names the commands that retire the other service. The script also needs `curl` and `zstd`, and names the command that installs a missing tool.

**The config check refuses models that don't fit.** The models of a helper's server must fit in the computer's `model_memory_gb`, as on every computer. On a PC, `model_memory_gb` is the GPU's memory left beside other programs, such as a Kev-engine.

To move to a newer Ollama, change the version and both hashes in `kit/ollama.mjs`, from the release's `sha256sum.txt`. Then run `setup-node.sh` on each helper.

**An older `site.json` keeps working.** A node may still list `models`, each with its own port, and name each model `<node>/<model id>`. The gateway counts port 11434 as an Ollama server named `ollama`.

### Comparing models

**Give each agent the server and model to compare.** An agent's `routes` can name a route or one cluster model:

```json
"agents": {
  "betty": { "routes": ["machine-2/ollama/large-local"] },
  "barb": { "routes": ["machine-2/mlx/large-mlx"] }
}
```

To move an agent to another server or model, change `site.json` and rerun `setup-host.sh`. The spend log then records the agent, the server and the model for each request, so runs compare by agent, server and model.

## Install, in order

1. **Control machine:** clone this repo to `~/recursica-knowledge` (see "The kit checkout" below).
   Write `~/recursica-stack/site.json` from `circlechat/site.example.json`, and add secrets to
   `~/recursica-stack/.env`.
2. `~/recursica-knowledge/circlechat/setup-host.sh`. It validates `site.json`, and stops before
   changing anything when `site.json` is wrong. Then it sets up the shared workspace,
   `~/recursica-workspace`, and its checkouts, copies Kev, and starts the app preview and the model
   gateway. It also installs the start-at-boot and hourly jobs (systemd or launchd).
3. **Every other machine:** copy `site.json` over (it holds no secrets), put its services'
   secrets in `~/.recursica-node.env`, and run `./circlechat/setup-node.sh <node name>`.
   **On each Windows computer**, also run `install-wsl-boot.ps1` once, as "WSL at boot on Windows" describes.
4. **The app preview's address:** `setup-host.sh` runs `tailscale serve` for the preview, as "Addresses on the tailnet" describes. With `site.proxy` set to `other`, point an HTTPS reverse proxy on the control computer at `127.0.0.1:<site.preview_port>`.
5. **The agents** run on the RecursicaChat 2.0 server. "Agents on RecursicaChat 2.0" describes how `rc-sync.sh` sets them up.

**On a Mac, any admin runs a setup as root, from root's copy of the kit, with one password.** The owner's account need not be an admin. From an admin's account:

```sh
sudo /opt/recursica-kit/current/circlechat/setup-host.sh
sudo /opt/recursica-kit/current/circlechat/setup-node.sh <node name>
sudo /opt/recursica-kit/current/circlechat/cluster/install-cluster.sh <computer>
sudo /opt/recursica-kit/current/circlechat/knowledge-mcp.sh
sudo /opt/recursica-kit/current/circlechat/deploy/install-secrets-helper.sh <runner account>
```

- Root takes the owner from `/etc/agent-cluster.conf`, as root's installers do, never root or the admin who ran sudo. The owner's home folder comes from the directory service.
- Each owner's step runs as the owner, with `sudo -u <owner> -H`, from `/`: the owner's Docker, Colima, Homebrew, git and Node, and each write in the owner's folders. Each setup runs `/bin/bash`, and started by root it drops the admin's PATH before its first command, since sudo on a Mac keeps it and it can hold Homebrew's folder, which the owner can change. Root's own PATH holds only the system's folders (`kit/setup-as.sh`).
- Root runs a setup only from its own copy, which the owner's account can't change. Started from the owner's checkout, the setup stops and names the command to run.
- A first install is the one exception. Before root's first copy or `/etc/agent-cluster.conf` exists, the owner runs the setup with sudo from the owner's checkout, such as `sudo ~/recursica-knowledge/circlechat/setup-host.sh`. `setup-host.sh` and `install-cluster.sh` then make root's copy.
- The update job runs no setup a person must run. Its post names the command above.
- A run as the owner works as before, with sudo for each root step. Linux is unchanged.

### WSL at boot on Windows

**On Windows, WSL starts only when someone signs in.** After an unattended restart, such as a 4 a.m. update, the cluster's services in WSL stay down until someone signs in. WSL also shuts down when idle. Run `circlechat/cluster/windows/install-wsl-boot.ps1` once on each Windows computer, in an Administrator PowerShell, as the account that owns the WSL distro:

```powershell
powershell -ExecutionPolicy Bypass -File \\wsl.localhost\<distro>\home\<you>\recursica-knowledge\circlechat\cluster\windows\install-wsl-boot.ps1 -DryRun
powershell -ExecutionPolicy Bypass -File \\wsl.localhost\<distro>\home\<you>\recursica-knowledge\circlechat\cluster\windows\install-wsl-boot.ps1
```

`-DryRun` prints the task, the change to `.wslconfig` and the old task's removal, and changes nothing. The script finds the distro from the script's own path. Pass `-Distro <name>` for another distro.

The script sets up the task, the idle settings and the removal of the old task:

1. **The task `AgentClusterWSL`** starts at boot, before anyone signs in, as the distro's owner. The task's logon type is S4U ("Do not store password"), so Windows stores no password. The task runs `keep-wsl.ps1` from `C:\ProgramData\AgentCluster\wsl`. The script holds the distro open, and starts the distro again whenever the distro stops. Only an administrator can change the script, and the owner can change only the `logs` folder. Each start and stop goes to `logs\wsl-keeper.log`.
2. **The idle settings** in the owner's `%UserProfile%\.wslconfig`, so WSL never shuts down when idle. A copy of the old file stays as `.wslconfig.agentcluster-backup`.
3. **The old task `Start-WSL-K3s-Ollama`** goes, but only after `AgentClusterWSL` runs and holds the distro open. Until then, the old task stays.

| Setting                            | What `-1` does                          | Needs                                                                     |
| ---------------------------------- | --------------------------------------- | ------------------------------------------------------------------------- |
| `[wsl2] vmIdleTimeout=-1`          | The WSL VM never shuts down when idle.  | WSL 2.5.8 or later, on Windows 11. Microsoft's docs name Windows 11 only. |
| `[general] instanceIdleTimeout=-1` | Each distro never shuts down when idle. | WSL 2.5.8 or later.                                                       |

WSL's source has both settings from 2.5.8, the first open-source release. The source has no older history, so the kit asks for 2.5.8. In both, a negative value sets no idle timer. With an older WSL, the script leaves `.wslconfig` alone and names the update: `wsl --update`.

**The idle settings take effect at the next WSL restart.** WSL reads `.wslconfig` only when WSL starts, and the script never stops WSL. Until the next restart of Windows or of WSL, the task alone keeps the distro running.

The script starts the task at once. WSL is already running, so the task joins the running distro, and nothing restarts.

**On the RustDesk server's computer, add `-RustDeskServer`.** The script then also writes `[experimental] hostAddressLoopback=true`, so the computer's own RustDesk client reaches the server by ID. "The server's own computer" under "The RustDesk server" explains why. The setting has three requirements. On a computer that misses one, the script stops before any change:

| Needs                                    | Source                                                                             |
| ---------------------------------------- | ---------------------------------------------------------------------------------- |
| `networkingMode=mirrored` under `[wsl2]` | Microsoft's docs: the setting applies only to mirrored networking.                 |
| Windows 11 version 22H2 or later         | Microsoft's docs.                                                                  |
| WSL 2.5.8 or later                       | WSL's source, from 2.5.8, the first open-source release. The docs name no version. |

Like the idle settings, `hostAddressLoopback` takes effect at the next WSL restart.

### Files in the agents' workspace

**An agent can change any file in the shared workspace, symlinks included.** A plain `cp -r`, `tee`
or `chmod -R` there would follow a symlink an agent put there, and change a file anywhere on the
computer. So the kit keeps three rules:

- **Every file the kit copies there comes from the kit checkout,** `~/recursica-knowledge`, never
  from a checkout in the workspace, which an agent can change.
- **Every write there goes through `circlechat/kit/safe-files.mjs`.** A symlinked folder on the way
  to a file is refused, and nothing is written there. Each file is written as a new file, then
  moved into place, so a symlink at the file's own name is replaced and the file the symlink names
  never changes. A read never follows a symlink. The Kev data push follows the same rules when the
  push reads the review notes from the workspace, before the notes go to a branch.
- **The key check never follows a symlink.** The check skips each symlink, never reads the file
  the symlink names, and names each skipped symlink in the report.

### The cluster's own stack's name

**`site.stack_name` names the cluster's own stack, the stack with no `site.tenant`.** The name is the stack's GitHub environment, and the stack's name in backups, Slack messages and logs. With no `stack_name`, the stack is named `cluster`. A client or demo stack takes its name from `site.tenant` instead, and the stack's environment is `client-<name>`.

- Set `stack_name` once, before the stack's first backup. A new name starts a new backup history and needs a GitHub environment with that name.
- The name is lowercase letters, digits and hyphens, and never starts with `client-`.

### The cluster's own site.json, outside the owner's home

**The cluster's own `site.json` can sit in a folder of root's, such as `/opt/cluster-environment/site.json`, instead of the owner's `~/recursica-stack`.** The setting is `SITE_FILE` in `/etc/agent-cluster.conf`. The harness's `environment.sh site cluster` writes the file from the stacks repo's main, root's, group `_recursicasite`, mode 640. That group's only member is the cluster's owner, so the owner's own steps can read the file and no agent's account can.

- **Turn it on:** `sudo SITE_FILE=/opt/cluster-environment/site.json /opt/recursica-kit/current/circlechat/cluster/install-cluster.sh <computer>`. The run stops when the file isn't there. It writes `SITE_FILE` to `/etc/agent-cluster.conf`, and later runs keep it.
- **Turn it off:** the same command with `SITE_FILE=` and no path. Every reader then reads `~/recursica-stack/site.json` again.
- **Who reads it:** every reader of the cluster's `site.json` finds the file through `clusterSiteFile` or `stackSiteFile` in `kit/stack-paths.mjs`, or `cluster_site_file` or `stack_site_file` in `kit/stack-paths.sh`. Root's jobs, the firewall step (`install-cluster.sh`, `firewall/pf-apply-tailnet.sh`), the installers, `rc-sync.sh`, `rc-service.sh`, `rc-session.sh` and the owner's tools all do. A client or demo stack's `site.json` is always its own. `kit/stack-paths.test.mjs` fails on a new reader that builds the path from the owner's stack folder.
- **What still reads the owner's copy:** the backup of the stack's files, `recursicachat/stack-backup.sh`, and its restore test. Keep `~/recursica-stack/site.json` as it is until those move too.
- **A conf the reader can't trust is ignored.** `SITE_FILE` counts only in a plain file root owns, with no write for group or others, and only as a full path of plain names.

### The kit checkout

**Clone this repo to `~/recursica-knowledge`, and run each kit command from that checkout.** The app's checkout sits in the agents' workspace, `~/recursica-workspace`. An agent could change a checkout inside the workspace, so the kit's checkout sits outside it.

**Root's services never run the checkout.** The owner's account can change the checkout, git's objects in it, and Homebrew's files, such as Homebrew's `node` and `git`. Code root runs from any of them would run with root's powers. So root's services run from root's own copy of the kit:

- **The copy:** `/opt/recursica-kit/<commit>`, with `/opt/recursica-kit/current` linked to the commit in use. Root owns every file, and no other account can change one (`cluster/kit-export.mjs`).
- **The commit:** the checkout's commit, once the checkout's origin names the kit's repo and GitHub shows the commit as verified on main. Root checks every file, folder and commit against git's ids, so a changed git, a changed object or a replace ref stops the copy. A link or a submodule in the commit stops the copy too.
- **Each hour:** the update job copies the checkout's new commit after the follow step and before the restarts. The cluster's channel gets one line for each new copy, and one alert for a commit that stops the copy. The last 3 copies stay.
- **Root's Node:** a Node 22 or newer that only root can change: the file and every folder above it belong to root, and neither the group nor other accounts can write to one (`root_node` in `kit/lib.sh`). The newest `/opt/node/v*/bin/node` comes first, then `/usr/local/bin/node` and `/usr/bin/node`. Homebrew's Node fails the rule. Set `KIT_ROOT_NODE` to name another.
- **Root's PATH:** only root's Node's folder and folders only root can change, in `/etc/agent-cluster.conf` (`install-cluster.sh`) and in the first copy's command (`kit_export_once` in `kit/lib.sh`). A folder another account can change, such as `/opt/homebrew/bin`, or a `/usr/local/bin` the owner can write, is never on it: a root script that called a tool by its bare name would reach a program that account can change, which is how the backups once ran Homebrew's `restic`. Root runs a program as another account only through `sudo -u`, and each such command sets that account's PATH itself, with `env PATH=...`. The owner's PATH comes from `cluster/owner-path.mjs`: root's Node, the system's folders, then `/opt/homebrew/bin` last, for the owner's Colima VM, `brew upgrade` and the owner's `git`. A service account's PATH holds root's own Colima, Lima and Docker's command (`VM_TOOLS_PATH` in `kit/root-tools.mjs`). Root runs `docker` as the owner for the owner's Colima VM, and as the RecursicaChat server's account, `_recursicachat`, for the server's VM (`rc-sync.sh`, `rc-clear.sh` and `build-pdftext.sh`). `kit/root-tools.test.mjs` fails when a script or LaunchDaemon root runs reaches a program in `/opt/homebrew/bin` without `sudo -u`. The test finds what root runs four ways (`kit/root-run.mjs`): the LaunchDaemons that run as root, the units the kit installs for root, the scripts that test for root, and root's copies of kit scripts. `kit/homebrew-free.test.mjs` fails when a file the kit installs names `/opt/homebrew` outside the owner's own lines the test lists, each with its reason, and when a PATH that root's scripts, root's LaunchDaemons or a service account's VM job sets holds a folder another account can change.
- **sudo's PATH:** on a Mac, `install-cluster.sh` writes `/etc/sudoers.d/agent-cluster-secure-path`, root:wheel, mode 440, with `Defaults secure_path="/usr/bin:/bin:/usr/sbin:/sbin"`, and `/usr/local/bin` last when only root can change it. macOS's own sudoers sets no `secure_path`, so a program named by its bare name after `sudo` was found on the PATH of the account that ran sudo, which can hold `~/.local/bin` or Homebrew's folder. The script writes the file under a name sudo ignores (`agent-cluster-secure-path.new`), checks it with `/usr/sbin/visudo -cf`, and moves it into place only when the check passes. A file that fails is removed, and the script stops. A new or changed file makes the nightly security check's sudoers part fail until a person accepts it ("A person accepts a change" below). On Linux, the distribution's sudoers sets `secure_path`. The kit's own `sudo` calls name `env`, `bash`, `true` and `cat` by their full paths.
- **The services:** the cluster agent, the update job, the cluster's Slack app, the GitHub token service, `rc-sync` and `rc-session` start through `cluster/kit-run.sh`, which resolves `current` once, so each service runs one commit from start to end. The secrets helper and the knowledge MCP server run root's Node too.
- **The RecursicaChat server's backups and restore tests:** `recursicachat/install.sh` writes `/opt/recursica-kit/current/circlechat` into the four scripts as the kit, and stops when a kit file the scripts run is missing from root's copy or another account can change one. The scripts run the kit's files on the server's own Node, `/opt/recursicachat/node/<version>/bin/node`, which only root can change. Their PATH holds only the system's folders, and no Homebrew folder.
- **Root's tools:** the four scripts run `restic` and `rclone` from `/opt/recursica-tools/bin`, never Homebrew's, and the cluster's guard runs `age` from there (the lockdown evidence, below). Each service account's VM runs root's Colima, Lima and Docker's command too ("Each service account's VM" below). `kit/root-tools.sh` installs each one as root, root:wheel, mode 755: `recursicachat/install.sh` runs it before it installs the scripts, and `forgejo/install.sh` and `gateway/install-tenant.sh` run it before they start a VM. `kit/root-tools.mjs` pins each tool's release by version, with the SHA-256 of each archive from the release's own checksum file: restic, rclone, Colima and Lima from each project's GitHub release, Docker's command from Docker's own static downloads, `download.docker.com/mac/static/stable/`, and age from its GitHub release, whose own digest of each archive is the source because the release has no checksum file. `kit/root-tools.sh <node> <tool>...` installs only the tools named. The script downloads each archive as root, into a folder only root opens. An archive whose SHA-256 differs from the pin installs nothing, and the installer stops. `/opt/recursica-tools/<tool>.sha256` records the archive's hash, so a tool already at the pin is never downloaded again. To move to a newer release, change the version, the addresses and the hashes in `kit/root-tools.mjs`, then run each installer again.
- **Each service account's VM:** the RecursicaChat server's, each Forgejo's and each sealed stack's gateway. Each VM's LaunchDaemon runs `colima-service.sh` with the PATH `/opt/recursica-tools/bin:/opt/recursica-tools/lima/bin` and the system's folders, so Colima finds root's `limactl` and `docker`. Lima comes as its whole release, in `/opt/recursica-tools/lima`: `limactl` finds its guest agents, templates and helpers beside its own folder. Before the release goes in, `kit/root-tools.sh` checks each name in the archive (no name outside the release's folder, no odd character), then the unpacked folder: only folders, files and links that lead to a file inside the folder, and no setuid or setgid bit. The new folder replaces the old one in one rename. The pins match the Homebrew versions each VM ran before the switch, Colima 0.10.3, Lima 2.3.0 and Docker 29.10.1, so a VM keeps its disk, its Lima files and its Docker engine. A running VM keeps the programs it started with until the VM's job restarts.
- **Root's Tailscale:** on a Mac, `tailscaled` runs as root, so it runs root's own build of Tailscale, never Homebrew's, which the owner's account can change ("Root's Tailscale on a Mac" below).
- **rclone never runs as root.** An rclone remote can name a command to run, and the owner's account can change the owner's rclone settings. So restic starts rclone through restic's `rclone.program` option, as the owner, with `sudo -u`, with the owner's rclone settings. rclone runs root's pinned copy, and sees only what restic has already encrypted.
- **The lockdown evidence:** the guard encrypts the evidence with `age`, as root. On a Mac it runs only root's pinned copy, `/opt/recursica-tools/bin/age`: `cluster/install-cluster.sh` installs it from root's copy of the kit with `kit/root-tools.sh <node> age`, from age's own release with the archive's SHA-256 checked, and the nightly security check compares it with its pin. Only the `age` program goes in, since the guard only encrypts. On Linux the guard runs the first `age` on root's PATH that only root can change, such as the distribution's. A copy of Homebrew's `age` never counts: the owner's account could have changed it. Without a copy, the evidence stays on the computer in a folder only root opens. `rclone` uploads the encrypted file as the owner.

`install-cluster.sh` and `setup-host.sh` make the first copy, from the checkout, as root. They stop when the checkout's commit isn't verified on main, and each root service keeps the unit it had. A kit repo off GitHub can't be verified, so `install-cluster.sh` stops for one.

Each script below checks the kit checkout first, with `circlechat/kit/check-kit.sh`:

- `setup-host.sh`, which installs the stack's jobs
- `deploy/install-secrets-helper.sh`, and the secrets helper, `agent-stacks-apply`
- `tenant/setup-pc.sh`, which installs `agent-stacks-disk`
- `cluster/install-cluster.sh`, and the cluster agent and the update job at each start

The check refuses a checkout in three cases:

- The checkout sits inside an agents' workspace: `~/recursica-workspace`, the older `~/circlechat-workspace`, or `~/tenants/<client>/workspace`.
- The group or other accounts can change the checkout, or a folder above the checkout. Fix the checkout with `chmod -R go-w ~/recursica-knowledge`, and a folder above the checkout with `sudo chmod go-w <folder>`.
- Another account owns a file or folder in the checkout. Fix the checkout with `sudo chown -R <owner> ~/recursica-knowledge`.

The refusal names the file and the command that fixes the checkout.

**The update job posts each refusal in the cluster's channel,** with the reason and the command that fixes the checkout. The post goes out once. The post repeats for a new reason, or 24 hours after the last post. The job then stops, and no update runs on the computer until the checkout passes. The job posts from the job's own file, and loads no other module from the refused checkout.

A root-owned folder with the sticky bit, such as `/tmp`, passes above a checkout. Other accounts cannot rename or delete the owner's folder there.

**Root's installers take the owner from the cluster's settings, not from the account that ran sudo.** `recursicachat/install.sh`, `forgejo/install.sh` and `gateway/install-tenant.sh` read the owner from the one `OWNER=` line of `/etc/agent-cluster.conf`, which `install-cluster.sh` writes (`kit/cluster-owner.sh`). So any admin may run them with sudo, and the owner's account doesn't need to be an admin.

- The file must be a plain file, not a link, root's, with no write for its group or others, and it must name one account other than root. Otherwise the installer stops before it changes anything.
- An `OWNER` given to the installer must be that same account.
- Before `install-cluster.sh` has written the file, on a first install, the owner is the account that ran sudo.
- A person must run the installer with sudo. The installer says which account ran it, when that account isn't the owner.
- `rc-sync.sh`, `rc-service.sh`, `rc-session.sh` and `rc-check-agent.sh`, run as root with `OWNER`, refuse an `OWNER` that isn't the account the file names.

**Root's copy of the kit is checked as root's, not the owner's.** A script root runs from `/opt/recursica-kit/<commit>`, such as `gateway/install-sealed.sh` and `recursicachat/install.sh` when a sealed stack's setup runs them from the copy, passes the check when the copy's `.kit-export.json` names the copy's commit, root owns every file and folder in the copy and each folder above it, and neither the group nor other accounts can change one. Anything there that another account owns, the owner's account included, fails the check. The refusal never says to give the copy to another account: run `setup-host.sh` to write the copy again. A checkout keeps the three rules above.

**The workspace keeps its own checkout of the app the preview serves.** The workspace holds no knowledge checkout and no copy of Kev. Every agent and program reads the skills from the knowledge MCP server, and Kev runs from the server's export. See "The knowledge MCP server".

**An older setup cloned `~/recursica-workspace/recursica-knowledge` and copied Kev to `~/recursica-workspace/kev`.** Nothing reads either folder now, and the setup leaves both alone. The clone was never updated after the clone, so its skills are stale. Remove both, as the owner, once nothing that ran from them is running:

```sh
rm -rf ~/recursica-workspace/recursica-knowledge ~/recursica-workspace/kev
```

On a computer set up while CircleChat 1.x ran, the workspace is `~/circlechat-workspace` until a person moves the folder.

**No kit script runs git in the workspace, as the owner or as root.** An agent can change each checkout there, the checkout's git settings and hooks included, and git runs the hooks and the filters a checkout's settings name. So:

- `setup-host.sh` clones each checkout once, when nothing is at the checkout's path, and never runs git in a checkout after that.
- A release upgrade moves only the kit checkout, `~/recursica-knowledge`, to each release. The job runs the setup from that checkout.
- With `updates.follow` set to `"main"`, the update job moves only the kit checkout, to each verified commit on main.

**The check finds a checkout that agents or other accounts could change.** The check cannot find a file that was changed before the check ran.

To move an existing install, clone this repo to `~/recursica-knowledge`. Then rerun each command below from the new checkout:

- `setup-host.sh`, once for each stack
- `install-secrets-helper.sh <runner account>`
- `install-cluster.sh <computer>`
- `setup-pc.sh`, on Linux or in WSL

### Colima and Ollama on a Mac

**On a Mac, `setup-host.sh` runs Colima and Ollama as LaunchDaemons.** Colima's daemon runs as the owner. Ollama's daemon runs its own pinned release, as its own hidden account. A LaunchDaemon starts at each start-up, before anyone logs in. Homebrew's services (`brew services`) are LaunchAgents, which start only when the owner logs in. The script stops each Homebrew service for Colima and Ollama and removes the service.

- **Colima:** the daemon runs the VM of the current Docker context, `colima` or `colima-<profile>`. A stopped VM has no Docker context, so with no Colima context, and no other Docker that answers, the profile is the folder `~/.colima/<profile>` that holds `colima.yaml`. With two or more such folders, the profile is the one the kit's daemon already runs. Otherwise `setup-host.sh` stops and asks for the stack's VM to be started with `colima start --profile <profile>`. The daemon runs `circlechat/kit/colima-service.sh`.
- **Colima, right after the install:** the daemon first stops a VM that runs outside the daemon, such as a VM started by hand, and that VM answers Docker until the VM stops. So `setup-host.sh` waits for the daemon's own `colima start`, then for Docker on the VM's own context. Docker answering alone proves nothing. When launchd stops the daemon, the script runs `colima stop`, then ends `colima start -f`. `colima start -f` keeps running after the VM stops. Without that step, the daemon never exits.
- **Colima, when the VM stops another way:** `colima-service.sh` checks the VM every 15 seconds. A VM that ran and then stopped, such as after `colima stop` by hand, ends the daemon, and launchd starts the VM again. `colima start -f` gets 10 seconds to end after the daemon stops `colima start -f`, then gets SIGKILL. The daemon never hangs on a stopped VM.
- **Ollama:** the daemon runs `ollama serve` on `127.0.0.1`. The port is the port of the control computer's Ollama server in site.json. The daemon runs with the server's settings from site.json ("Model servers"). With no Ollama server in site.json, no Ollama daemon is installed. Quit the Ollama app and remove the app from the login items. The app otherwise takes the same port.
- **Ollama's own account:** every prompt to a local model passes through the server. Homebrew's Ollama belongs to the account that installed Homebrew, so that account could change the server's program. So `setup-host.sh` takes five steps, in `kit/ollama-mac.sh`:
  1. **The pinned release.** The script downloads Ollama's macOS archive, at the version pinned in `kit/ollama.mjs` (`OLLAMA_MAC_RELEASE`). The script checks the archive's SHA-256 against the pinned hash before unpacking the archive. A different hash stops the script, and nothing is installed. The release goes to `/opt/recursica-ollama/<version>`, owned by root. A release already there, with the pinned hash, is not downloaded again.
  2. **The account.** A hidden account, `_recursicaollama`, has no login shell and no password.
  3. **The models.** The account owns `/var/lib/recursica-ollama`, mode 700, which holds the models. The first run moves the models the owner's Ollama pulled, `~/.ollama/models`, into that folder, with one rename. The server stops first, and a live model run stops the setup before the move (`kit/live-runs.mjs`). Nothing is downloaded again. When the two folders sit on different disks, the script moves nothing and names the commands to move the folder by hand.
  4. **The daemon.** `io.recursica.ollama` runs the release's `ollama serve` as the account, with cloud off.
  5. **The cloud check.** The script checks that the running server has cloud off, as "Model servers" describes.
- **The owner's `ollama` command still works.** The command is a client: `ollama pull`, `ollama list` and `ollama run` talk to the server on its port, so a pulled model goes to the server's folder. Set `OLLAMA_HOST=127.0.0.1:<port>` when the server's port is not 11434.
- **A newer Ollama:** change the version, the URL and the hash in `OLLAMA_MAC_RELEASE` in `kit/ollama.mjs`, from the release's `sha256sum.txt`. Then run `setup-host.sh`. A Homebrew upgrade of Ollama changes only the owner's client, so the update job restarts nothing.

**`setup-host.sh` stops, and changes nothing, while a LaunchDaemon outside the kit runs Colima or Ollama.** The kit's daemons are `io.recursica.colima` and `io.recursica.ollama`. A second daemon for the same VM, or for the same port, would fight with the kit's daemon. The check reads each daemon in `/Library/LaunchDaemons`. A daemon whose label starts with `io.recursica.` belongs to the kit. The message names each other daemon, such as `local.colima` or `local.ollama`, and the commands to retire the daemon.

To hand a Mac's Colima and Ollama to the kit:

1. **Move each daemon's settings to site.json.** An Ollama daemon's `OLLAMA_CONTEXT_LENGTH`, `OLLAMA_NUM_PARALLEL` and `OLLAMA_KEEP_ALIVE` become the Ollama server's `context_length`, `parallel` and `keep_alive`. An older `site.json` lists `models` on the node instead of `servers`: move the models to an Ollama server, and rename each model in `routes` and `agents` from `<node>/<model id>` to `<node>/ollama/<model id>`.
2. **Retire each daemon,** with the commands from the message:

   ```sh
   sudo launchctl bootout system/local.colima && sudo rm /Library/LaunchDaemons/local.colima.plist
   sudo launchctl bootout system/local.ollama && sudo rm /Library/LaunchDaemons/local.ollama.plist
   ```

   Booting out a Colima daemon stops the VM, and every container of the stack stops with the VM. Booting out an Ollama daemon stops Ollama. Run step 3 right after step 2.

3. **Run `setup-host.sh`.** The script installs the kit's daemons, and Colima's daemon starts the VM. Each container with a restart policy starts with the VM. The script then brings up the rest of the stack.

A client stack's VM sits in the client's disk image, and the "Unlock stack" workflow starts that VM. The VM gets no daemon.

#### The ports the stack's VM forwards to the Mac

**The stack's VM forwards a port to the Mac only on `127.0.0.1`, and never a port below 1024.** Without a rule, Colima forwards a port a container publishes with no address, such as `docker run -p 8080:80`, to every address of the Mac, and so to every network the Mac is on. `kit/lima-override.yaml` holds the same two rules as the RecursicaChat 2.0 server's VM (`recursicachat/lima-override.yaml`), and a test keeps the two the same:

- Ports 1 to 1023, on any address in the VM: never forwarded. The VM's sshd (22) and DNS server (53) are among them.
- Ports 1024 and up that the VM opens on every address: to `127.0.0.1` only.
- A port the VM opens on `127.0.0.1` still goes to `127.0.0.1`, by Colima's own rule. The gateway publishes each of its ports there, and `tailscale serve` passes the Tailscale ports to those local ports, so the gateway's ports don't change.

`kit/lima-override.sh` installs the file as the owner, never as root, at `~/.colima/_lima/_config/override.yaml` (under `$COLIMA_HOME` when set), mode 600. `setup-host.sh` runs it before it installs Colima's daemon. A link, changed text or a wrong mode installs the file again, through a new file renamed over the old one, so a link is replaced, never followed. Lima reads the file at each start of a VM in that folder. The script never restarts the VM. A client stack's VM keeps its own `COLIMA_HOME` in the client's disk image, and gets no rules.

To apply it on a Mac set up before the file existed:

1. **Install the file,** as the owner, from the kit's checkout once it holds this change:

   ```sh
   circlechat/kit/lima-override.sh
   ```

2. **Restart the VM, at a time when no run needs the gateway.** Every container of the stack stops while the VM restarts, and each one with a restart policy starts again with the VM:

   ```sh
   sudo launchctl kickstart -k system/io.recursica.colima
   ```

3. **Check the forwards.** Each line the VM's forwarder opens on the Mac must be `127.0.0.1`, at port 1024 or above, and the gateway must answer as before:

   ```sh
   lsof -nP -iTCP -sTCP:LISTEN | awk '$1 == "ssh" || $1 == "limactl"'
   curl -s http://127.0.0.1:<site.gateway_local_port>/health    # {"ok":true}
   curl -s -o /dev/null -w '%{http_code}\n' "http://$(tailscale ip -4):<site.gateway_port>/health"   # 401: served, and a key is needed
   tailscale serve status    # unchanged
   ```

4. **Check a bare publish.** A container published with no address must reach `127.0.0.1` only:

   ```sh
   docker run -d --rm --name forward-check -p 18080:8080 node:22 node -e 'require("http").createServer((q, s) => s.end("ok")).listen(8080)'
   sleep 5; lsof -nP -iTCP:18080 -sTCP:LISTEN    # 127.0.0.1:18080, not *:18080
   docker rm -f forward-check
   ```

## The job runners and port jobs

A port is too long and too heavy for an agent turn, so each port runs as a **job** on a **job
runner** (`circlechat/jobd`): one container per job, capped at the node's `jobs.memory_gb`, at most
`jobs.slots` at once. A port goes to the first job runner with room, best first by
`jobs.priority`. `agents/adapter-dev-porter/runtime/hermes.md` explains the design.

1. **Give Porter a GitHub App** with Contents and Pull requests on the target adapters only
   (`porter.targets`), and no merge rights, as "GitHub access for agents" describes. Protect
   `main` on each target with a ruleset whose bypass list is empty. The app's bot identity keeps
   the pull requests reviewable by the whole team.
2. **On each job-runner machine** (a node with `jobs`), put these in `~/.recursica-node.env`:
   `JOBD_TOKEN` (copied from the control machine's `.env`), and, when a webhook takes the job's
   result, `PORTER_HOOK_URL` and `PORTER_HOOK_SECRET`. The file holds no cloud key and no GitHub
   token. The machine's user needs Docker access. Then run `setup-node.sh <node>`: it builds the
   `recursica/porter-job` image and starts the job runner on `jobs.port`. On the control computer,
   run `setup-host.sh` first, so the gateway exists.

A job runner only runs the porter job type for the repositories in `porter.targets`, so a
request cannot run an arbitrary command. The job's secrets reach the container by name, never on
a command line. Each job sends the job's model requests to the control computer's gateway, with
the gateway key for the job's task, and asks for the `coder` route, never a model ("Agents"). A job that runs out of memory ends as `out_of_memory` and is
reported; the machine keeps running.

### The Docker VM's size

**On a Mac, size the Docker VM for its jobs, plus 8 GB.** A Mac runs Docker in a Colima VM. The VM keeps the memory its guest has used, because the guest's file cache grows toward the VM's size and macOS doesn't take that memory back while the VM runs. Memory the VM holds is memory the models can't use. The VM needs room for its port jobs at their caps (`jobs.slots` × `jobs.memory_gb`), plus 8 GB for the stack's containers and the guest. `setup-node.sh` warns when the VM is bigger, and goes on. A job's container is capped at `jobs.memory_gb`, file cache included, and the guest has no swap, so a job that runs out of memory ends inside the VM, and macOS never swaps for it.

**To shrink the VM,** pick a quiet time: the VM's restart stops the gateway and LiteLLM for a minute or two.

1. **Check nothing is running.** No agent turn or job: the job runner's `/health` shows `"running":0`, and the spend log has no new lines for 10 minutes.
2. **Write down the VM's disks,** to check afterwards that the VM kept them: `ls -li ~/.colima/_lima/_disks/colima/datadisk`, `docker images -q | wc -l`, `docker volume ls -q | wc -l`, and `docker ps -a --format '{{.Names}} {{.Status}}'`.
3. **Set the new size** in `~/.colima/default/colima.yaml`, such as `memory: 40`. Colima's service (`io.recursica.colima`) starts the VM with that file and no size of its own.
4. **Restart the service:** `sudo launchctl kickstart -k system/io.recursica.colima`. The service stops the VM cleanly, and launchd starts it again.
5. **Check the VM was resized in place.**
   - `colima list` shows the new size, and `docker info --format '{{.MemTotal}}'` shows a little less than it.
   - The data disk has the same inode and size as before.
   - The image and volume counts match, and each container is up again.
   - A resize never needs `colima delete`, which deletes the data disk.
6. **If the size didn't change,** stop the service with `sudo launchctl bootout system/io.recursica.colima`. Then run `colima start --profile default --memory 40` and `colima stop --profile default`, and start the service again with `sudo launchctl bootstrap system /Library/LaunchDaemons/io.recursica.colima.plist`.
7. **To undo,** set the old size and restart the service the same way.

**A job's container sees only the job's work folder.** Each job has two folders in the job runner's job folder, such as `~/.recursica-jobs`:

- `<job>/`, mode 700, holds the job runner's files: `meta.json`, `gateway.env` and `job.log`.
- `<job>/work/` is the container's `/work`, with `package.md` and the job's `report.md`.

The job runner reads `report.md` without following a link, up to 1 MB (`JOBD_REPORT_MAX_BYTES`). A larger report gets a 413 answer. A link or a named pipe at `report.md` counts as no report.

**A job runner listens on `127.0.0.1` and the computer's Tailscale addresses, never on the office network.** `setup-node.sh` reads the Tailscale addresses with `tailscale ip`. Without Tailscale, the job runner listens on `127.0.0.1` only, and other computers cannot reach the job runner. The control computer's job runner listens at the control computer's `tailnet_address`. On Linux, `host.docker.internal` is Docker's bridge address, where no job runner listens.

**On the control computer, port jobs reach the gateway as `cc-gateway`, on the jobs' closed network, `jobs-egress`.** `setup-host.sh` connects the gateway to that network whenever the network exists, before the gateway starts.

## Clients: one isolated stack each

**Give each client, and each demo, a separate stack.** A stack is one client's workspace, secrets, Slack channel, model gateway and job runner. A client's stack shares no data with the cluster's own stack or another client's stack. Several stacks can run on one computer. A demo stack (`site.kind` `"demo"`) follows the same rules as a client stack, including the recorded permission for cloud models. A trial stack (`site.kind` `"trial"`) follows them too, with more refusals, as "A trial stack" describes.

### The stack's computers

**Pick the computers for each stack:** one computer from the cluster's site.json, such as one PC or one Mac, or the whole cluster.

- **One computer:** that computer is the stack's control computer. The computer runs the stack's gateway in the stack's own Docker VM.
- **The whole cluster:** the cluster's control computer runs the stack's gateway, in the stack's own Docker VM.

The stack's site.json records the choice in `site.computers`, `["<computer>"]` or `"cluster"`, and lists only the picked computers. The stack's agents, jobs, local models and Kev's model then use only those computers. `setup-host.sh` checks the stack's computers and ports against the cluster's own site.json, `~/recursica-stack/site.json`.

**Write the stack's site.json with `circlechat/kit/stack-site.mjs`:**

```bash
node circlechat/kit/stack-site.mjs ~/recursica-stack/site.json acme demo machine-2 > site.json
node circlechat/kit/stack-site.mjs ~/recursica-stack/site.json acme client cluster > site.json
```

### Cloud keys for a demo

**Setting up a demo always asks:** "Give this demo cloud model keys, such as Claude or Grok, with billing attached? [y/N]". Each cloud key comes with billing, so a demo needs a recorded permission, the same as a client stack.

- **No**, the default: the demo gets no `model_keys` and no cloud route, and runs on local models only. site.json records `"cloud_models": { "allowed": false }`.
- **Yes:** the script asks for each provider and model, such as `anthropic:claude-sonnet-5-5,xai:grok-4`. Then the script asks who granted the permission and who pays. The script records the answers in the demo's `site.cloud_models` and `model_keys`. The first key is the key named `default`, which every agent uses. Each other key is named for the key's provider: name the key's agents in site.json. Add an Azure or Bedrock key to site.json by hand.

**Without a person at the keyboard, such as from Claude Code, give the answer as an option.** The script then stops unless the command has `--cloud-keys`, and never answers yes without the option:

```bash
node circlechat/kit/stack-site.mjs ~/recursica-stack/site.json acme demo machine-2 --cloud-keys none > site.json
node circlechat/kit/stack-site.mjs ~/recursica-stack/site.json acme demo machine-2 \
  --cloud-keys anthropic:claude-sonnet-5-5 --granted-by "Person A" --payer operator > site.json
```

**Add the key values yourself, outside Claude Code,** with `circlechat/deploy/set-model-keys.sh <site.json> <owner/private repo>`. The script asks for each key's value at the keyboard and shows nothing on the screen. The script saves each value as a `MODEL_KEY_<NAME>` secret in the stack's GitHub environment, through `gh`. The script refuses to run without a terminal, or inside a Claude Code session. Then run the "Deploy secrets" workflow for the stack.

The script copies the picked computers, their routes and the agents from the cluster's site.json. The script gives the stack the first ports that no stack in `~/tenants` uses. Check `repos` before the first setup.

**Model servers that keep no data serve several stacks,** such as Kev's model and the local models. The cluster's own stack starts each server, from `services` in the cluster's site.json. A stack's site.json lists the same servers and models, with no `services`. Each stack still gets the stack's own gateway, gateway keys, job runner and ports. Give a client a separate model server when the client's contract requires one.

### Limits: a smaller computer for a demo

**Optional limits make a large computer act like a smaller one,** so a demo can show how a smaller computer performs. Add the limits to stack-site.mjs, such as `--cpus 4 --memory-gb 16 --model-memory-gb 16`, or set `limits` on a picked computer:

```json
"limits": { "cpus": 4, "memory_gb": 16, "model_memory_gb": 16 }
```

- `cpus` and `memory_gb`: the most cores and memory for the stack's Docker VM and for each job. Create the VM with that size, such as `disk-image.sh vm acme 4 16 100`. `setup-host.sh` and `setup-node.sh` stop when the stack's VM is bigger.
- `model_memory_gb`: the memory the computer gives the stack's models.

**A model that does not fit is left out.** Each computer gives the stack's models the smaller of `model_memory_gb` and the limit. `setup-host.sh` leaves out each model that does not fit, in site.json's order, and prints a line for each one. A large model on a PC with 16 GB of GPU memory is left out, for example. A route with no model left goes too. An agent with no route left uses the stack's other routes. The setup stops when no model fits. The cluster's own stack has no limits: its config check refuses models that don't fit, as "Model servers" describes.

The limits choose the models and size the stack's VM and jobs. A shared model server still runs at the large computer's speed.

### Set up a stack

1. **Create the stack's encrypted disk image, then the stack's Docker VM,** on the stack's control computer. Do the same on each other picked computer that runs the stack's jobs. See "Encrypted client stacks" below. `disk-image.sh vm <client>` creates the Docker context `colima-<client>`.
2. **Write the stack's site.json** at `~/tenants/<client>/stack/site.json` with stack-site.mjs. The script sets these fields:
   - `site.tenant`: the stack's short name, in lowercase.
   - `site.kind`: `"client"` or `"demo"`.
   - For a demo, `site.cloud_models` and any `model_keys`, from the answer about cloud keys.
   - `site.docker_context`: the stack's Docker context, `colima-<client>`.
   - `site.computers`: the picked computers.
   - `site.port`, `site.preview_port` and `site.gateway_port`: three ports no other stack uses, and each job runner's `jobs.port`. `site.port` was CircleChat 1.x's port. The config check still keeps the port apart from the others.
3. **For a client stack, ask the client whether the agents may send the client's data to a cloud model provider.** Until the client says yes, the stack runs local open-weight models only. When the client says yes, record the permission in `site.cloud_models`:

   ```json
   "cloud_models": { "allowed": true, "granted_by": "Person A, acme.com", "granted_on": "2026-10-20", "payer": "client-byok" }
   ```

   `payer` says who pays. `operator` means the company that runs the cluster pays, with a virtual card made for the client. `client-byok` means the client supplies the client's own key. The older value `border-ramp` means the same as `operator`, and still passes.

4. **Put the stack's secrets,** including the Slack app's `SLACK_BOT_TOKEN`, in the stack's GitHub environment, as "Secrets in GitHub" describes.
5. **Run every kit script with `TENANT=<client>`**, such as `TENANT=<client> ~/recursica-knowledge/circlechat/setup-host.sh`. Use the same prefix for `setup-node.sh` on each picked computer that runs jobs.
6. **The stack's address:** `setup-host.sh` gives the stack's app preview `https://<host>:<site.preview_port>`, as "Addresses on the tailnet" describes.

With `TENANT=<client>`, the stack lives in `~/tenants/<client>/`: the stack's folder, `~/tenants/<client>/stack`, and the workspace, `~/tenants/<client>/workspace`. A stack set up while CircleChat 1.x ran keeps `~/tenants/<client>/circlechat` until a person moves the folder. The stack's containers, Docker network, ports and background jobs all carry the client's name. The stack's job runner reads secrets from `~/tenants/<client>/node.env`.

The config check refuses a client or demo stack in these cases:

- The stack has no `site.tenant`.
- The stack has no `site.docker_context`.
- `site.computers` picks one computer, and the stack lists another computer, or the picked computer is not the control computer.
- `site.computers` is `"cluster"`, and the stack leaves out a computer of the cluster, or names another control computer.
- The stack uses a port of the cluster's own stack.

The config check also refuses a client stack that sets `data.repo`. Review data from a client's code stays in the client's stack. With no recorded permission in `site.cloud_models`, the config check also refuses a `model_keys` block, every cloud route and Porter on a client or demo stack. The secrets helper refuses to deploy a cloud key to the stack.

A stack with no `site.tenant` keeps the names a single install uses.

## Encrypted client stacks

**Keep each client stack in an encrypted disk image with the client's own key.** The image holds the client's whole stack in `~/tenants/<client>`. The stack holds the stack's folder, the workspace, the job folder, the secrets file and the logs. The client's Docker VM lives inside the image too, in `~/tenants/<client>/colima`. Each client stack runs on the Docker engine in the stack's own VM, never on a shared Docker engine.

| Computer                   | Disk image                                           | Docker VM                                     |
| -------------------------- | ---------------------------------------------------- | --------------------------------------------- |
| A Mac                      | An encrypted APFS sparse bundle in `~/tenant-images` | A Colima profile, with Apple's virtualization |
| Linux, or Windows with WSL | A LUKS image file in `/var/lib/agent-stacks/images`  | A Colima profile, with QEMU and KVM           |

1. **On Linux or in WSL, prepare the computer once.** Run `~/recursica-knowledge/circlechat/tenant/setup-pc.sh` as the account that owns the stacks. The script installs QEMU, Lima, Colima and cryptsetup, and adds the account to the `kvm` group. The script also installs `agent-stacks-disk`, the part of `disk-image.sh` that runs as root. The hourly update job replaces `agent-stacks-disk` after the kit changes `disk-helper.sh`, as "Updates" describes. Rerun the script when the kit changes the version of Lima or Colima. The update job posts each new Lima or Colima release in Slack, as "Updates" describes.
2. **Create the key in the password manager,** at least 24 random characters. Add the key to the client's GitHub environment as `STACK_DISK_KEY`.
3. **Create the image before the client's Docker VM:** pipe the key into `./circlechat/tenant/disk-image.sh create <client> 200g`. The image grows as the stack grows, up to the size given. On Linux and in WSL, `sudo` asks for the owner's password, so run the command in a terminal.
4. **Create the Docker VM** with `./circlechat/tenant/disk-image.sh vm <client> <CPUs> <memory GiB> <disk GiB>`, such as `vm acme 8 32 100`. The VM mounts `~/tenants/<client>` and no other folder. The VM never becomes the current Docker context, so a plain `docker` command never reaches a client's VM.
5. **Copy `circlechat/deploy/unlock-stack.yml`** to `.github/workflows/unlock-stack.yml` in the private repo of stacks.

After every restart of the computer, the client's image stays closed. Run the "Unlock stack" workflow with the stack and the computer. The workflow passes `STACK_DISK_KEY` to the secrets helper, which opens the image and starts the Docker VM. On Linux and in WSL, the secrets helper opens the LUKS image as root. The owner's account then starts the VM. Docker then starts each container of the stack. The key never touches the disk. Run the same workflow with `lock` to stop the VM and close the image.

**Check the stack's isolation** with `./circlechat/tenant/isolation-check.sh <client>`, while the stack is open. The pass/fail table covers the stack's Docker context and Docker engine, containers, volumes, networks, folders, VM mounts and ports.

**Give each `colima` command the client's Colima folder,** such as `COLIMA_HOME=~/tenants/<client>/colima colima status --profile <client>`. Without `COLIMA_HOME`, Colima looks in the folder for VMs outside any image.

**WSL needs nested virtualization** for the Docker VMs. Windows 11 turns nested virtualization on by default, and `ls /dev/kvm` in WSL shows the device. When `/dev/kvm` is missing, add `nestedVirtualization=true` under `[wsl2]` in `%UserProfile%\.wslconfig`. Set `memory=` in the same file high enough for every stack's VM, plus the services outside the VMs. Then run `wsl --shutdown` in PowerShell and reopen Ubuntu.

Deleting the image and the key makes the client's data unreadable for good.

## The sealed stack check

**A stack that runs under its own accounts, with its own folders, gets a check of its own walls:**
`circlechat/cluster/sealed-check.mjs`. Root runs it, before the stack takes real data and on a
schedule after. It prints one PASS or FAIL line per check, then PASS or FAIL for the whole, and exits
0 or 1. A line names a folder, a file, an account or a port, never what a file holds. The tenant
isolation check above covers a stack in a disk image; this one covers a stack whose walls are Unix
accounts, pf and sign-in.

The check reads `/etc/agent-cluster/sealed-check.conf`, or the file given, one check a line:

```
folder /opt/example-acme              # no outsider may read, write or enter it
outsider _knowledgemcp                # an account that must not open a sealed folder
sealed-account _example_acme          # no main-file may name it
main-file /srv/main/site.json         # a file or folder of the other stacks
gateway /srv/acme/gateway.json        # the sealed gateway: counts-only log, no cloud, no Kev
litellm /srv/acme/litellm.yaml        # no message logs, no cloud key
listen 3300 _example_acme             # pf keeps the port to the account, and the account listens
anchor agentguard                     # the anchor with the loopback rules (agentguard if absent)
recursicachat 3400 example.com        # Google only, for the domain, with passwords off
forgejo 3300                          # no page without signing in, no password form, no sign-up
```

- **Each kind but `listen`, `anchor` and `forgejo` must appear at least once,** so a file that
  forgot a kind can't pass. An account the computer doesn't have fails, since an unknown account
  can open nothing and would pass every folder check.
- **The check file and its folder must be root's alone:** owned by root, with no write for the group
  or others. Otherwise the check stops before it runs anything.
- **A folder is opened as each outsider,** with `sudo -u`, so the account's groups and any ACL count.
  A missing folder fails.
- **A main file is read for each sealed account,** as a whole name. A folder is read file by file,
  without `.git` and `node_modules`.
- **`listen` needs a Mac:** pf must be on, the anchor must hold a loopback rule that keeps the port to
  the account (`firewall/loopback.mjs` writes it), and only that account may listen on the port.
- **`recursicachat`** reads `/api/state` on 127.0.0.1: sign-in with Google on, password sign-in off.
  Then `/auth/google/start` must send Google the domain as `hd`. The server checks the same claim on
  the way back.
- **`forgejo`** asks with no sign-in: a page must send the browser to sign in, the sign-in page must
  have a Google button, neither the sign-in page nor the sign-up page may have a password field, and
  the API must refuse a request with no sign-in and one with a username and password.

The script imports nothing from the kit, only node's own modules, so root can run a root-owned copy.
`ci/sealed-check.sh` runs it on GitHub's macOS runner, as root, with real accounts, folders, pf and
listeners: it must pass, then fail with the folder open, with a main file that names the sealed
account, and with the pf rule gone.

## Addresses on the tailnet

**The app preview listens on `127.0.0.1` only, and `tailscale serve` gives the preview an HTTPS address on the tailnet.** The full setup, `setup-host.sh` with no option, runs the rule when `site.proxy` is `tailscale`, the default:

```bash
tailscale serve --bg --https=<site.preview_port> http://127.0.0.1:<site.preview_port>
```

- **Only the tailnet reaches the address.** The setup never turns on Tailscale Funnel, which opens a port to the internet.
- **The setup checks the rule** in `tailscale serve status`. The setup stops when the rule is missing, when the rule passes to another port, or when Funnel serves the port. The message names the port and the fix.
- **Without Tailscale on the computer,** the setup prints the command to run after Tailscale is installed.
- **With `site.proxy` set to `other`,** the setup leaves `tailscale serve` alone. Point an HTTPS reverse proxy on the computer at the preview's port.
- **The setup never removes a rule.** `tailscale serve reset` would clear every rule, the gateway's too. CircleChat 1.x's rule stays until a person removes the rule, as in `tailscale serve --https=443 off`.
- **The setup never names a Tailscale Service.** Every rule it runs is the computer's own: no `--service`, `advertise`, `drain` or `clear`. A Service another program runs on the computer stays as it is.
- **With `site.app_preview` set to `retired`,** the stack has moved off the always-on dev server. The setup starts no `betty-proto` container and runs no rule for `site.preview_port`. It removes neither one left from before: it names each, with the command to remove it, `docker rm -f betty-proto` and `tailscale serve --https=<site.preview_port> off`. The app's checkout in the workspace stays. Any other value stops the config check.
- **Offboarding a client** turns off the client's rules.

## Secrets in GitHub

**Keep each stack's secrets in GitHub, in the private repo that holds the stacks' site.json files.** GitHub records each change, and more than one person can update a secret. GitHub never shows a secret again after the secret is saved. Keep a copy of each secret in a password manager.

1. **Create one GitHub environment per stack** in the private repo. Name each client stack's environment `client-<name>`. Name the cluster's own stack's environment after `site.stack_name` in the cluster's site.json, or `cluster` when site.json sets no name.
2. **Require an approval** in each environment's settings, under "Required reviewers", where the GitHub plan offers the setting. A workflow then waits for the approval before the workflow reads the environment's secrets. On a plan without required reviewers, a run reads the secrets at once.
3. **Add the stack's secrets to the environment**, with the names in the table below. Add cloud key values with `circlechat/deploy/set-model-keys.sh`, in your own terminal, outside Claude Code.
4. **Copy `circlechat/deploy/deploy-secrets.yml`** to `.github/workflows/deploy-secrets.yml` in the private repo.
5. **Install a GitHub self-hosted runner on each computer**, for the private repo only, under a separate account. Give the runner a label with the computer's name from site.json.
6. **Run `~/recursica-knowledge/circlechat/deploy/install-secrets-helper.sh <runner account>`** on each computer, as the account that owns the stacks. The runner's account can then run one command as root: the helper that writes the secrets. The hourly update job replaces the helper after the kit changes `apply-secrets.sh`, as "Updates" describes.
7. **Run the "Deploy secrets" workflow** with the stack and the computer. The workflow writes each secret to the file that reads the secret. With "restart" on, the workflow then restarts each service that reads a changed value.

**A deploy restarts a service only for a changed value, and never restarts kev-engine.**

- A secret with the same value as the file's line stays as the line is, and the log says `<name> unchanged`.
- With "restart" on, a service restarts only when a value that the service reads changed. jobd reads `JOBD_TOKEN`, `PORTER_GIT_NAME`, `PORTER_GIT_EMAIL`, `PORTER_HOOK_URL` and `PORTER_HOOK_SECRET`. Each service in site.json reads the service's `secret_env`.
- kev-engine never restarts from a deploy, on any computer. When a value kev-engine reads changes, the deploy writes the value. The deploy then posts in the cluster's channel that kev-engine needs a restart by a person. A key rotation is the one exception. See "Rotate the shared tokens". To restart kev-engine with the new value, run `KIT_RESTART_KEV=1 ~/recursica-knowledge/circlechat/setup-node.sh <computer>` on the computer, as the owner, when the engine is idle. A plain `setup-node.sh` run holds the restart, as "Machines" describes.
- A changed value in the control computer's `.env` restarts nothing. Each program reads `.env` at each run. The model gateway reads only its own copy of `KEV_ENGINE_KEY`, `kev-engine.key` in its state folder, which the deploy writes beside `.env`, and the gateway reads the copy at each request.
- The log names the real result for each service: `restarted <service>`, `<service> is not installed`, `<service> failed to restart`, or a restart and then a stop. A failed restart fails the workflow.

**A deploy needs no password-free sudo for the account that owns the stacks.** The runner's account runs the helper as root, and the helper takes each step that needs root itself. The owner's account runs only the Docker steps. After a deploy that changes a control computer's cloud keys, the helper takes two steps:

1. **As root:** the helper writes the gateway's state folder and LiteLLM's master key. On a Mac, the owner owns each one, so Colima's VM can mount the files. The helper refuses a symlinked state folder, and a secrets file with a symlink or a second hard link.
2. **As the owner:** `setup-host.sh --secrets-only` recreates the model gateway in Docker.

The helper finds the stack's folder the way the kit does: `~/recursica-stack`, or `~/circlechat` before a person moves the folder.

The helper starts in `/`, so no command the owner runs prints `getcwd` errors from the runner's work folder. Never add a `NOPASSWD` sudo rule for the owner's account.

The node secrets file is `~/.recursica-node.env`, or `~/tenants/<client>/node.env` for a client or demo stack.

| Secret in GitHub                                | File the helper writes                                                                               | Read by                                                                                                                                          |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `MODEL_KEY_<NAME>`, such as `MODEL_KEY_DEFAULT` | `model-keys.env` on the control computer                                                             | The model gateway, and nothing else                                                                                                              |
| `SLACK_BOT_TOKEN`                               | `.env` on the control computer, for each stack                                                       | The stack's scripts, through the cluster's Slack app                                                                                             |
| `KEV_ENGINE_KEY`                                | `.env` on the control computer                                                                       | The copy of `KEV_API_KEY` for a program that calls kev-engine: the model gateway, for a program's `gateway.kev` (`gateway-state/kev-engine.key`) |
| `JOBD_TOKEN`                                    | `.env` on the control computer, and the node secrets file                                            | Each job runner. No program sends a port job today                                                                                               |
| `PORTER_HOOK_URL`, `PORTER_HOOK_SECRET`         | `.env` on the control computer, and the node secrets file                                            | Each job runner, which sends each job's result to the webhook                                                                                    |
| `APP_KEY_<AGENT>`, such as `APP_KEY_ALAN`       | `/var/lib/agent-stacks/github-apps/<environment>/<agent>.pem` on the control computer, owned by root | The GitHub token service, and nothing else. See "GitHub access for agents"                                                                       |
| `KEV_API_KEY`                                   | The node secrets file                                                                                | Kev's model                                                                                                                                      |

The workflow passes every `MODEL_KEY_<NAME>` secret in the environment, with no list to keep. The helper still accepts `ANTHROPIC_API_KEY` as the older name of `MODEL_KEY_DEFAULT`. The helper never writes a cloud key to `.env` or to a node secrets file. The workflow passes every `APP_KEY_<AGENT>` secret in the environment too. The Kev notes push's key is `APP_KEY_KEV_DATA`, written to `kev-data.pem` in the same folder. `CC_CHECK_PASSWORD` belonged to CircleChat 1.x's agent check: the helper writes nothing for the secret, and asks for the secret's removal.

**Limit write access to the private repo.** A person who can edit a workflow can read the secrets of each environment the workflow uses. The required approval in step 2 keeps a changed workflow from reading secrets without an approval.

## Rotate the shared tokens

**Rotate the cluster's three shared tokens with `circlechat/deploy/rotate-tokens.sh`.** The tokens are `CLUSTER_TOKEN`, `JOBD_TOKEN` and `KEV_API_KEY`. Run the command in a terminal on any computer with `gh` and Node:

```sh
circlechat/deploy/rotate-tokens.sh --repo <owner>/<stacks repo> --site <stack folder>/site.json
```

- `--check` runs the checks and changes nothing.
- `--only cluster`, `--only jobd` or `--only kev` rotates only the named token. Repeat `--only` for two tokens.

**The command asks for a one-day GitHub token, and the token never shows on the screen.** Paste the token at the prompt. Make a fine-grained personal access token with these settings:

| Setting           | Value                                                       |
| ----------------- | ----------------------------------------------------------- |
| Resource owner    | The organization that owns the repo of stacks               |
| Expiration        | Custom: the next day                                        |
| Repository access | Only select repositories: the repo of stacks                |
| Actions           | Read and write: the command starts and reads the runs       |
| Environments      | Read and write: the command saves the environment's secrets |
| Metadata          | Read-only, which GitHub always sets                         |

Leave every other permission at "No access". Delete the token after the rotation. The command starts each run on `main`, so the token needs no Contents permission.

**The command changes one token at a time, and deploys each token before the next one.** Each Deploy secrets run writes every secret in the environment. Changing all three tokens at once would switch all three in the first run.

1. **Checks.** The command checks the token's permissions. Next, a check run on each computer with a kev-engine checks that Barb isn't running. The run also checks that the engine is idle. A check run writes nothing. When a check fails, the command stops, shows why, and changes nothing.
2. **`CLUSTER_TOKEN`.** The command saves a new value, then starts every computer's run at once. Each cluster agent restarts.
3. **`JOBD_TOKEN`.** The command saves a new value. The command then starts at once the runs of each computer with jobd and of the control computer. Each jobd restarts.
4. **`KEV_API_KEY` and `KEV_ENGINE_KEY`.** The command saves one new value in both secrets. The command then runs one computer at a time, the best engine first, as `kev.priority` orders the engines. Each run checks again, then restarts kev-engine once, with the new key. The run waits until the engine answers to the new key.

**Each value is 32 random bytes. No value is ever shown, written to a file or put on a command line.** `gh` gets the one-day token in `GH_TOKEN`, and each value on stdin.

**kev-engine stops only for a key rotation, and only while Barb isn't running and the engine handles no request.** The rotation is the only program that restarts kev-engine. A rotation's run passes `kev_rotation` to the secrets helper, with the SHA-256 of the new key as proof. The helper restarts kev-engine only when the proof matches the new key and the key changed. The helper checks two things before writing anything:

- **Barb isn't running.** The control computer's cluster agent reads Barb's state from the RecursicaChat server's database, and reports the state in `/status`. No agent named Barb passes. A Barb with no message queued or in a turn, and no service request open, passes too. A database the agent can't read fails the check.
- **The engine is idle.** The helper reads the engine at the `--host` in the kev-engine service's `args` in site.json. With no `--host`, or with 0.0.0.0, the helper reads the engine at 127.0.0.1. The helper takes three readings over 10 seconds. No connection is open to the engine's port at any reading. The engine's `GET /v1/models` shows nothing queued, and the same count of answered requests at the first and last readings.

When a check fails, the run writes nothing and fails. The engine keeps running with the key in the engine's file. A connection that opens between the checks and the restart puts the old key back and fails the run.

**After a failed kev-engine run, run the command again with `--only kev` before any other Deploy secrets run.** GitHub then holds the new key, and the failed computer's file holds the old key. Another run would write the new key without a restart. The engine would then hold a different key from the engine's file.

**Each switch stops the token's users for a short time:**

| Token           | What stops, and for how long                                                                                                                                                                                                                                                            |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CLUSTER_TOKEN` | Each agent refuses the other's checks and button actions between the two restarts. The gap lasts a few seconds to about a minute. The cluster posts a computer as down only after 3 minutes without an answer. The Slack app reconnects in a few seconds after the Slack app's restart. |
| `JOBD_TOKEN`    | Each jobd stops for a few seconds while jobd restarts. No program sends a port job today, so no caller has to switch.                                                                                                                                                                   |
| `KEV_API_KEY`   | Each engine stops while the engine loads the model again, one engine at a time. Kev moves on to the next engine when one engine doesn't answer or refuses Kev's key. No program calls kev-engine today, so no caller has to switch.                                                     |

**The command knows the callers of kev-engine and jobd.** Barb and Porter called the two services from CircleChat 1.x, which was retired on November 21, 2026. No program calls kev-engine or jobd today. When a new program calls kev-engine or jobd, add the program to the callers list at the top of `rotate-tokens.sh`. Then make the rotation write the program's key.

## GitHub access for agents

**Each agent that pushes to GitHub has a GitHub App of the agent's own,** such as Porter. An app replaces a personal access token. An app's token lasts at most one hour, covers only the agent's repos, and never depends on one person's account.

**The app's private key never leaves root's file on the control computer.** The token service holds the key and gives each agent only a token:

1. **The secrets helper** writes `APP_KEY_<AGENT>` to `/var/lib/agent-stacks/github-apps/<environment>/<agent>.pem`. Root owns the file, with mode 600. The file sits outside the stack's folder, so no agent, container, `.env` file or backup holds the key.
2. **The token service,** `github-tokens` on the control computer, runs as root (`circlechat/github/token-service.mjs`). The service makes an installation token for each agent. Each token covers the agent's repos and permissions in site.json.
3. **A port job on another computer** asks the token service for a token over Tailscale. The service's port is `site.github_token_port`, 4010 when unset. The job shows the job's task key from the gateway. The token covers only the job's repo, which must be one of Porter's repos. The job asks for a new token after 45 minutes.

**Commits use the app's bot identity.** The bot's name is `<app-slug>[bot]`, with the bot's noreply email address. A port job sets the identity in git's settings.

**A stack with no `github_apps` block keeps working, with no push access.** The setup installs no token service, and no agent gets a token. The Kev notes push has an app of the push's own, in `data.github_app` (see "Kev's review data"). With `data.github_app` alone, the token service makes only the push's token.

### Set up each app

1. **Print the manifests:** `node circlechat/github/manifest.mjs`. Each agent's manifest names the app, the permissions and no webhook. Alan's app adds Issues.
2. **Create each app** from the organization's settings, under Developer settings, GitHub Apps. Follow the steps the script prints.
3. **Install each app** on only the agent's repos.
4. **Generate a private key** for each app. Save the key's text as `APP_KEY_<AGENT>` in the stack's GitHub environment. GitHub refuses a secret name that starts with `GITHUB_`, so the name starts with `APP_KEY_`.
5. **Add the `github_apps` block** to site.json. Each agent's entry holds the app ID, the installation ID, the slug, the repos and the permissions:

   ```json
   "github_apps": {
     "alan": { "app_id": 1, "installation_id": 2, "slug": "acme-alan", "repos": ["acme/knowledge"],
               "permissions": { "contents": "write", "pull_requests": "write", "issues": "write" } }
   }
   ```

6. **Deploy the secrets,** then run `setup-host.sh`.

**The personal access tokens are retired.** The helper writes no `ALAN_GITHUB_PAT`, `BETTY_GITHUB_PAT` or `PORTER_GITHUB_PAT`, and removes each one from the node secrets files. Delete the three secrets from each GitHub environment, and revoke each token on GitHub.

**The key check also finds private keys,** such as in a backup.

## Repo settings on GitHub

**Set up each new repo the way the plan repos are set up,** with `circlechat/github/protect-repo.sh`:

```bash
bash circlechat/github/protect-repo.sh acme/recursica-app acme/recursica-docs
```

The script changes only the repos on the command line. For each repo, the script sets these settings:

| Setting                     | What the setting does                                                                                         |
| --------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Ruleset "Protect main"      | No deletion and no force push on the default branch. Each change arrives in a pull request.                   |
| Ruleset "Only admins merge" | Only a repo admin merges a pull request into the default branch. Nobody pushes to the branch.                 |
| Secret scanning             | On, with push protection: GitHub refuses a push that holds a known kind of secret.                            |
| Dependabot                  | Alerts and security updates on.                                                                               |
| Workflow token              | Read-only, and unable to approve a pull request.                                                              |
| Branch deletion             | On: GitHub deletes a pull request's branch after the merge.                                                   |
| Forking                     | Off, for a private repo. A public repo keeps GitHub's setting.                                                |
| `dependabot.yml`            | A pull request that adds the file, for the repo's package systems, when the repo has no `dependabot.yml` yet. |

A ruleset with the same name, in any case, is updated in place, so a second run adds no copy. The `dependabot.yml` checks daily, with a 7-day cooldown and one pull request for each package system, like this repo's file. A second run reuses the open pull request.

**The token.** The script asks for a GitHub token with a one-day expiry, and keeps the token only in `GH_TOKEN`. gh gets an empty settings folder for the run, so gh never reads or saves this computer's gh login. A fine-grained token needs these permissions on each repo:

- Administration, Contents and Pull requests: read and write.
- Secret scanning alerts: read.

Run the script in a separate terminal, and revoke the token after the run.

**The table.** The script reads each setting back from GitHub, and prints one row for each repo and setting. A setting that GitHub refused shows as `FAILED`, and the script ends with an error. For example, secret scanning on a private repo needs GitHub Secret Protection on the organization's plan.

## Outgoing filter

**Each stack's port jobs reach only the sites on the stack's allowlist.** A job runner starts each job on a closed Docker network, `jobs-egress`, with no route out. The only exit is the stack's filter, `cc-jobs-egress`: Squid from Ubuntu's LTS packages.

The allowlist holds GitHub, the npm and Python package registries, and the stack's other computers. The sites in `egress.allow` in site.json join the list. No cloud model provider is ever on the list. Port jobs reach cloud models only through the model gateway. The config check refuses a cloud model provider in `egress.allow`.

**The filter opens five ports and never a model server's port.** The five ports are:

- 80 and 443, for websites
- 7400, for the job runner
- 8009, for Kev's model
- `site.gateway_port`, 4000 by default, for the model gateway

A model server's own API can delete or download a model, such as Ollama's API on port 11434. Only the model gateway reaches a model server. The gateway's LiteLLM container sits on the gateway's Docker network, which has a route out. LiteLLM reaches each model server directly, without the filter. The filter leaves out every port that site.json gives a model server, such as an mlx-lm server's port. The config check refuses a model server on one of the five ports.

**A refused site gets a Slack alert, with no buttons,** because a job cannot wait. To allow a site for good, add the site to `egress.allow` in the stack's site.json through a pull request. Then rerun `setup-node.sh` on each computer that runs jobs. Set `"egress": { "enabled": false }` only for a stack with no port jobs.

**The filter's image, `recursica/egress:<hash>`, is built once for each version of `circlechat/egress`.** The tag carries a hash of the folder's files, so `setup-host.sh` and `setup-node.sh` use the same image. After a build, each script recreates each filter container that runs another image, with the container's mounts and networks.

CircleChat 1.x's agents had a filter of their own, `cc-egress`, with "Allow once" buttons in Slack. That filter and the buttons are gone. A button left in an old Slack post answers "unknown action".

## Privacy rules for agents

**The model gateway removes personal information before a request reaches a cloud model.** Presidio, Microsoft's open-source masking service, finds names, email addresses, phone numbers and similar details. The gateway replaces each one before the request leaves. Presidio's analyzer and anonymizer run as `cc-presidio-analyzer` and `cc-presidio-anonymizer`, on the gateway's network. Masking is on by default for a client stack with cloud models. Set `"privacy": { "mask_pii": false }` in site.json only when the client asks. Masking is a separate setting for each stack: with masking on or off, every request passes the gateway.

**A client stack gets no GitHub App for Alan while the stack uses the public knowledge repo.** The config check refuses `github_apps.alan` on such a stack.

## Cloud models and the model gateway

**Every agent and every port job sends each model request to the stack's model gateway.** The cluster's own models answer by default. A cloud model answers only when the task's "Cloud models" setting allows a cloud model. No cloud key leaves the gateway.

**No task source runs today, so the cluster's models answer every request.** CircleChat 1.x was the gateway's task source, with each task's "Cloud models" setting. With 1.x gone, each request is outside a task, and the gateway calls no cloud model. The cloud keys stay in place for a later task source (`createGateway`'s `db` in `gateway/router.mjs`).

### Cloud keys

**Name each cloud key in `model_keys` in site.json.** Each named key, such as `default`, `betty` or `acme-grok`, records three things:

- `provider`: the key's provider, such as `anthropic`, `xai` or `openai`. The gateway also takes `gemini`, `mistral`, `groq`, `deepseek`, `openrouter`, `azure` (with `api_base`) and `bedrock` (with `region`).
- `model`: the cloud model the key calls, such as `claude-sonnet-5-5`.
- `agents`: the handles of the agents that use the key. An agent that no key names uses the key named `default`.

```json
"model_keys": {
  "default": { "provider": "anthropic", "model": "claude-sonnet-5-5", "agents": [] },
  "acme-grok": { "provider": "xai", "model": "grok-4", "agents": ["barb"] }
}
```

Any mix works: one key for every agent, one key per agent, or a key shared by a few agents.

**Keep each key's value in the stack's GitHub environment,** as `MODEL_KEY_<NAME>`: `MODEL_KEY_DEFAULT` for `default`, and `MODEL_KEY_ACME_GROK` for `acme-grok`. A Bedrock key's value is `<access key id>:<secret access key>`. The secrets helper writes each value to `model-keys.env` on the control computer. On Linux, root owns that file. Only the gateway reads the file. The gateway reads each key from the file when the gateway starts, never from an environment variable. `docker inspect` then shows no key. The job containers, the `.env` files and the backups hold no cloud key. Keep each provider's spend limit in the provider's console.

**On a Mac, the stack's owner can read the cloud keys, and the agents still cannot.** Docker on a Mac runs in a VM, such as Colima's. The VM reads the Mac's files as the stack's owner, never as root. The stack's owner therefore owns `model-keys.env` and the `gateway-state` folder, with the same modes as on Linux. Every program that runs as the owner can read the keys. Only the gateway's LiteLLM container mounts `model-keys.env`, so no job container can read the file. The owner's account controls Docker on Linux too, so root ownership never kept the keys from the owner.

**A stack with no `model_keys` block keeps working.** The cloud model in the stack's routes becomes the key named `default`, which every agent uses. `setup-host.sh` moves the stack's `ANTHROPIC_API_KEY` out of `.env` and into `model-keys.env` as `MODEL_KEY_DEFAULT`. Rename the GitHub secret to `MODEL_KEY_DEFAULT` after that move.

### Agents

**Set each agent's routes and cloud switch in `agents` in site.json:**

```json
"agents": {
  "betty": { "routes": ["local-large"] },
  "loki": { "routes": ["local-small"], "cloud": false }
}
```

- `routes`: the routes the agent's gateway key may use, or single cluster models (`<node>/<server id>/<model id>`). The agent asks for the first route. An agent that `agents` leaves out may use every route.
- `cloud`: the agent's cloud switch, on by default. With the switch off, the gateway never calls a cloud model for the agent, whatever the task's setting says.

**An agent never names a model.** It asks for a route by its role, and site.json maps each route to models. The roles are `coder`, `judge`, `general`, `fast`, `reasoning` and `vision`. A route lists the cluster's local models, so a request stays local unless the task's setting and the stack allow the cloud. The gateway sends a name that is not one of the agent's routes to the agent's first route.

**Porter's port jobs ask for the `coder` route.** A stack with `porter` needs a `coder` route, and when `agents.porter.routes` is set, the list must include `coder`. The config check refuses either one missing. A local-only stack runs Porter on its local `coder` model.

**Each agent has the agent's own gateway key.** `rc-sync.sh` makes the key for each RecursicaChat 2.0 agent, as "Agents on RecursicaChat 2.0" describes. The gateway keeps only a hash of each key. A gateway key reaches only the agent's routes, and works only from the stack's own containers and computers. No agent holds LiteLLM's master key. To revoke one agent's key, run `sudo node circlechat/gateway/keys.mjs revoke <CC_DIR>/gateway-state <handle>`. The other agents keep working. The next run of `rc-sync.sh` gives the agent a new key.

### Which model answers

**The task's setting decides, for each request.** The gateway reads the setting from the task source, and keeps a copy for at most one minute. The task source is the RecursicaChat 2.0 server, whose tasks have a "Model use" setting ("Model use on RecursicaChat 2.0" below). Without a RecursicaChat 2.0 server, no task source runs, and every request uses the cluster only.

| Setting            | Model use on RecursicaChat 2.0             | Who answers                                                                                                                           |
| ------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| Cluster only       | Local only, the default                    | A cluster model, every time                                                                                                           |
| Cloud after a wait | Local, then cloud if significantly delayed | A cluster model, unless the cluster gives the task no answer for the stall, 15 minutes by default. Then the agent's cloud key answers |
| Cloud now          | Cloud from the start                       | The agent's cloud key, from the first request, so the work runs beside the cluster's other work                                       |

- **The stack's permission comes first.** With no permission for cloud models (a client or demo stack without `site.cloud_models.allowed`), with the agent's cloud switch off, or with no cloud key for the agent, every request uses the cluster, whatever the task's setting says.
- **A request waits for a busy cluster as long as the cluster needs.** A busy or failing cluster is never a reason to call a cloud model. A cluster that answers 429 is busy, and the gateway tries again until the cluster answers, with a back-off of up to 1 minute.
- **A request stops waiting when LiteLLM keeps failing.** LiteLLM fails when LiteLLM refuses or drops the connection, or answers 5xx. After 2 minutes of such failures in a row, across every request, the gateway answers 503 with a `Retry-After` of 60 seconds. The error names LiteLLM's last error, such as "LiteLLM, the model server's front, isn't answering: ECONNREFUSED". Any answer from LiteLLM, a 429 included, starts the count again. The bound is `LITELLM_DOWN_MS` in `gateway/router.mjs`.
- **Each failed try gets a line in the spend log** ("The spend log"), so a wait at the gateway always shows.
- **The task's clock starts at the gateway's first request for the task.** The stall counts from the first request, and ends at the cluster's first answer. There is no time to finish: once the cluster has answered, a long task stays on the cluster. A changed setting starts the clock again, so a task turned from Cloud from the start to Local, then cloud tries the cluster again for a fresh stall.
- **An unknown setting, or a task source that does not answer, means the cluster only.**
- **A request outside a task uses the cluster only,** such as a chat mention or a heartbeat.
- **The gateway finds the task from the agent's running turn,** which the task source records. A port job's gateway key names the job's task.
- **When the gateway cannot tell a request's task, the request uses the cluster only.** An agent can have more than one running turn, or a turn outside a task. Every move to the cloud shows on one task, so a request the gateway cannot place in one task never goes to the cloud, whatever the settings say. The spend log gives the reason "the request could not be placed in one task". Such a request starts no task's clock.
- **A stack with no cluster model fails a Cluster only task.** The gateway posts a comment on the task that says why, once per task.

### What reaches the gateway

**The gateway passes on model requests only:** `POST /v1/chat/completions`, `/v1/completions` and `/v1/messages`. Every other path gets a 404, even with a valid gateway key. LiteLLM's own endpoints, such as key and model management, stay out of reach.

**The gateway listens on two ports.**

- Port 4000 inside the stack's Docker networks: the port jobs on the control computer, through `jobs-egress`.
- `site.gateway_port`, 4000 unless site.json sets another port: the port for port jobs on other computers. `setup-host.sh` opens this port on the control computer's Tailscale address only. The port takes only a task key, for every request, `/health` included.

With the outgoing filter off, the control computer's own port jobs use `site.gateway_port` on `127.0.0.1`.

**`site.gateway_local_port` adds the agents' port on `127.0.0.1`, for a RecursicaChat 2.0 server on the control computer.** RecursicaChat 2.0 runs outside Docker and calls each agent's model through the server's model proxy, so the server, not the agent's container, reaches the gateway. With the setting, `setup-host.sh` publishes the router's port 4000 on `127.0.0.1:<site.gateway_local_port>`, with the outgoing filter on too, and never on another address.

- **The port takes an agent's gateway key,** as port 4000 does inside Docker. The key reaches only the agent's routes in site.json, with the agent's cloud switch. `rc-sync.sh` gives the agent's key to RecursicaChat as a provider's key.
- **The router's address check admits the server.** A connection to a port Docker publishes reaches the router from the gateway address of the router's own Docker network, in Colima's VM or on Linux. That address is in the network's range, which the router allows (`allowedSources` in `gateway/router.mjs`). Every program on the computer can reach `127.0.0.1`, so the key, not the address, decides.
- **Only a stack with a RecursicaChat 2.0 server of its own sets the port**: the cluster's own stack, or a client or demo stack that names its server ("A second RecursicaChat 2.0 server on the same Mac"). The config check refuses the setting on any other client or demo stack, and refuses a port another setting uses: `site.port`, `site.preview_port`, `site.gateway_port`, `site.gateway_port + 1`, `site.github_token_port`, the filter's ports, and each computer's model servers, job runner and Kev-engine. A new client or demo stack's ports avoid the setting's port.
- **`setup-host.sh` stops when a check of the port fails.** The port must answer `/health` on `127.0.0.1`, answer 401 to a model request with no gateway key, and answer on no other address of the computer, Tailscale's included.
- **Leave the setting out** for a stack with no RecursicaChat 2.0 server. With the filter on, the agents' port then stays inside Docker.

**The control computer's operating system decides how the port for port jobs reaches Tailscale.**

| Control computer           | Docker publishes the port for port jobs on | Tailscale's port `site.gateway_port`                   |
| -------------------------- | ------------------------------------------ | ------------------------------------------------------ |
| Linux, or Windows with WSL | The Tailscale address                      | Docker's port                                          |
| A Mac with Colima          | `127.0.0.1:<site.gateway_port + 1>`        | `tailscale serve --tcp` passes the port to `127.0.0.1` |

On a Mac, Docker runs in Colima's VM, and the VM does not hold the Mac's Tailscale address. Docker therefore publishes the port on `127.0.0.1` only. `setup-host.sh` then runs `tailscale serve --bg --tcp=<site.gateway_port> tcp://127.0.0.1:<site.gateway_port + 1>`. The other computers keep the same address, the control computer's Tailscale address and `site.gateway_port`.

**On a Mac, `setup-host.sh` stops when a check of the gateway's port fails.** Each run checks three facts:

- `tailscale serve status` passes `site.gateway_port` to the port on `127.0.0.1`.
- The port on `127.0.0.1` answers 401 to a request without a task key.
- Neither gateway port answers on the Mac's other addresses, such as the office network.

Keep `site.gateway_port + 1` free on a Mac. The config check refuses `site.port` or `site.preview_port` on that port. A new client or demo stack gets a gateway port with the next port free too. Offboarding a client turns off the client's `tailscale serve` port.

**The gateway's Docker network is `gateway-models`,** or `gateway-models-<client>` for a client or demo stack. LiteLLM, the router and the masking services join the network, and nothing else. The router starts on the network and publishes its ports there. A computer set up while CircleChat 1.x ran keeps 1.x's networks, `circlechat_default` and `circlechat_models`, until a person runs `migrate-off-1x.sh` ("Moving a computer off CircleChat 1.x's names"). Every setup uses those networks while they exist, and moves nothing. The gateway reads no database.

### Reply caps

**Every request to a cluster model carries a cap on the reply's length.** Ollama goes on generating after a caller hangs up, so the cap travels with each request. The gateway sets `max_tokens`, and LiteLLM passes it to Ollama as `num_predict`, which Ollama stops at. A model's thinking counts toward the cap.

```json
"reply_caps": { "judge": 11264, "reasoning": 10240, "general": 11264, "coder": 7168 }
```

- The cap is the route's `reply_caps` entry, or 16384 tokens for a route without one. The config check warns about each route to a cluster model without a cap.
- A caller's own lower `max_tokens` stands. A higher one goes down to the cap. A caller's `num_predict` is dropped, at the top, in `options` and in `extra_body`.
- Size each cap from the route's real replies: `node circlechat/gateway/reply-caps.mjs <CC_DIR>/gateway-logs/spend.jsonl site.json` prints each route's replies and a cap 1.5 times the longest, rounded up to a whole 1024.
- The config check refuses a cap below 256, a name that is not a route, and a cap at or above the `context_length` of a model on the route.
- The morning summary lists the day before's replies that stopped at a cap, and the callers that hung up while a cluster model answered (`circlechat/cluster/reply-cap-note.mjs`).
- The gateway reads the caps from `gateway.json` when the gateway starts. A change takes effect when `setup-host.sh` next recreates the gateway.

### The spend log

**The gateway writes one line per request to `<CC_DIR>/gateway-logs/spend.jsonl`.** Each line holds these fields:

- the time, the task and the agent
- the key's name, or `cluster` for a cluster model
- the route, and the server and model that answered: `server` is `<node>/<server id>` for a cluster model, or the provider for a cloud model
- `backend`: the model's name in `site.json`, such as `machine-2/mlx/large-mlx`
- `asked`: the name a request gave when it named no route, such as a model's name, cut to 80 characters. The request went to the agent's first route. An agent asks for a route by its role and never names a model, so `asked` shows an agent or a tool that still does.
- the status and the token counts
- `switch`: `{ "n": <n>, "reason": "stalled" | "cloud_from_start" }` on the request that moved its task to the cloud, the task's n-th move
- where the request's time went, in milliseconds:

  - `gateway_wait_ms`: from the request's arrival to the send of the try that answered it. It holds the gateway's retries and back-offs while the cluster is busy or down.
  - `upstream_ms`: from that send to the answer's end, the model server's wait and work together.
  - `server_wait_ms`, for a cluster model: the request's estimated wait for a free slot at the model server, part of `upstream_ms`. `ahead` is the place in that queue, when the request waited.
  - `tries`: the tries the gateway sent, the cloud's included.
  - `slots`, for an agent with a share of the model's slots ("Model servers"): `{ "agent": "<name>", "cap": <share>, "wait_ms": <ms>, "ahead": <n> }`. `wait_ms` is the wait for one of the agent's slots, part of `gateway_wait_ms`. `ahead` is the request's place in the agent's queue, when the request waited.

- `reply_cap`: the cap the gateway sent, when the cap was the reply's limit, and `at_reply_cap: true` on a reply that stopped there ("Reply caps")
- status 499: the caller hung up before the answer ended. A cluster model may go on generating to the cap.
- a failed try to the cluster, while the request goes on: `try_failed: true`, the status, `reason`, `failure` and `retry_in_ms`, the back-off before the next try. The status is 502 when LiteLLM didn't answer, or the cluster's own status, such as 503 or 429. `tries` counts the tries so far. Each request still ends with one line of its own, so a count of requests skips the `try_failed` lines.
- `failure`, a fixed word for what went wrong, on a failed try or a request the gateway ended:
  - `litellm_unreachable`: LiteLLM refused or dropped the connection.
  - `cluster_error`: the cluster answered 5xx.
  - `cluster_busy`: the cluster answered 429.
  - `litellm_down`: status 503, after LiteLLM failed for 2 minutes in a row ("Cloud models and the model gateway").
  - `share_wait`: status 429, after the request waited 10 minutes for the agent's share ("Model servers").
  - `answer_broke_off`: status 502, LiteLLM's answer stopped before the answer's end.
  - `gateway_error`: status 502, the gateway could not reach a model.

The log holds no prompt and no answer.

**`GET /health/slots` shows what each request holds, for a person on the control computer.** The route answers only 127.0.0.1 inside the gateway's container:

```bash
docker exec cc-gateway node -e 'fetch("http://127.0.0.1:4000/health/slots").then((r) => r.text()).then(console.log)'
```

- `handles`: each gateway handle's model requests in flight, with `max_parallel`, `daily_requests` and `sent_today` for a program's key with caps.
- `shares`: each agent's share of each model, with `cap`, `busy` and `waiting`.
- `litellm`: `failing`, and while LiteLLM fails, `failing_since`, `failed_tries` and `last_error`.

The answer holds handle and model names and numbers only, with no key, prompt or answer. The slots live in the gateway's memory, so a restart of the gateway starts with every slot free. The day's count of a program's requests stays on disk.

**The model server's wait is an estimate.** Ollama's timings hold the server's work, not the server's wait, so the gateway counts the requests it sends to each cluster model. A model has the slots of its server's `parallel` in site.json, and an mlx-lm server has one. A request sent while every slot is busy waits until the oldest request ahead of it ends. A request to a route counts on the route's first cluster model. Requests that reach the server some other way, such as a bench, don't count, so the estimate is a floor. A server with no `parallel` in site.json uses its own default, which the gateway can't see, so its requests log no `server_wait_ms`.

**A cluster model's reply carries Ollama's own timings.** LiteLLM's Ollama chat transform keeps Ollama's token counts and drops Ollama's timings. `gateway/start-litellm.py` wraps that transform before LiteLLM starts. So the reply's `usage` gets `prompt_eval_duration`, `eval_duration` and `load_duration`, in nanoseconds, from Ollama's reply. A caller can read the server's own time there. Only a model with `context_length` in site.json gets them, because only that model goes to Ollama's own chat API, `/api/chat`. A streamed reply carries no timings. When LiteLLM's code differs from what the wrap expects, the script writes one line to stderr, such as `start-litellm: replies carry no Ollama timings: ...`, and LiteLLM starts as before.

### A sealed stack

`"sealed": true` in a client or demo stack's `site` block marks a stack whose material must stay on the cluster and reach no other stack. The site check then refuses each of these settings:

- a cloud model: `site.cloud_models.allowed: true`, `model_keys`, or a route that names a cloud model
- `privacy.mask_pii`, which applies only to cloud calls
- `backup`
- Slack: `site.slack_channel_id` and `notify`
- Kev and the usage export: a service's `gateway.kev`, `health_report` and `kev_labels`

A sealed stack with a RecursicaChat 2.0 server must also set `recursicachat.google_domain`. The kit's `run.sh` turns password sign-in off on every server it installs. So only Google accounts of that domain get in.

The gateway's spend log then keeps a fixed list of fields, each with a checked shape (`gateway/router.mjs`, `countsOnly`):

- the time, and the task, agent, route, key, server, model and backend, as names from site.json
- the status, the token counts, the reply cap and whether the reply reached it
- the waits and times, the tries, and the share of a model's slots
- the switch count, and how many tasks a request could have been in

Error text and the caller's own words, such as the model name a request asked for, are dropped, since either can quote the request. LiteLLM keeps no message in its logs and no spend or error log of its own.

The cluster's updater and the morning summary read only the cluster stack's own spend log. A sealed stack set up under its own account, with its own Docker VM (`site.docker_context`), shares neither the log nor the VM with the cluster stack.

### A trial stack

`"kind": "trial"` in a stack's `site` block marks a short-lived stack for guests, in a VM of its own, which the harness's trial setup makes and tears down. Nothing of a trial may leave it or outlive it. Like a client or demo stack, a trial needs `site.tenant` and `site.docker_context`. The site check refuses each of these settings on a trial (`kit/render.mjs`, `trialErrors`):

- a cloud model: `site.cloud_models.allowed: true`, `model_keys`, a route that names a cloud model, and `privacy.mask_pii`
- backups: `backup`, and a RecursicaChat 2.0 server without `recursicachat.backups: false`
- Slack, as on a sealed stack: `site.slack_channel_id` and the `notify` block. A trial posts nothing to Slack. The one Slack line before a trial ends comes from root's hourly job on the cluster's Mac, with counts only.
- Google sign-in: `recursicachat.google_client_id` and `recursicachat.google_domain`.
- Kev and a data repo: the `data` block, and a service's `gateway.kev` and `kev_labels`
- the usage export: a service's `health_report`

A trial uses the cluster's models only, so the secrets helper refuses a cloud key for it. A trial is never sealed: its walls are its VM's.

**A trial's server has no Google sign-in.** It runs inside the trial's VM, from the harness's trial image, never on the cluster's Mac: `recursicachat/render.mjs` refuses to render it, so `install.sh` never installs it, and it gets neither `rc-clear` nor save and reset. Everyone on it signs in with a password, so the trial image sets `CIRCLECHAT_PASSWORD_SIGNIN=all`: the server takes `members` or `off` only with Google, or no admin could sign in. Each guest is a member that the trial setup makes through the admin API. The guest chooses their own password with a one-time key the setup makes with the server's CLI (`cli.ts password-key`), so nobody else knows it. The setup's own login ends when the setup finishes and is checked gone, so no admin can sign in afterward; the workspace's owner stays, locked, with a password nobody knows. No one signs up. Every server `run.sh` starts keeps password sign-in off.

**A trial's Forgejo is local-only,** as "Forgejo: a git server on the control Mac" describes.

### A client or demo stack's gateway

**A client or demo stack's model gateway runs under an account of its own, in a Colima VM of its own, when the stack is sealed or sets `site.gateway_local_port`.** `setup-host.sh` starts no gateway for such a stack. It says so, and names the command. The cluster's own stack, and a client or demo stack without the port, are set up as before (`kit/render.mjs`, `ownGateway`).

The stack sets `site.gateway_local_port`. The gateway's agents' port listens there, on the Mac's 127.0.0.1 only. The site check refuses a sealed stack without it, and a tenant longer than 16 characters, because each name below carries the tenant.

The gateway holds no cloud key. The site check refuses `model_keys`, `site.cloud_models.allowed: true`, a route that names a cloud model, and `privacy.mask_pii` on such a stack. The spend log keeps only the count and timing fields, as a sealed stack's does ("A sealed stack"), and LiteLLM keeps no message in its logs. Only root reads the log, in the gateway's home folder, and nothing on the cluster sums it.

The names, from `site.tenant` (`kit/render.mjs`, `tenantGateway`). A dash in the tenant becomes an underscore in the account.

| What               | For the tenant `acme`                        |
| ------------------ | -------------------------------------------- |
| account            | `_gateway_acme`, hidden, no shell            |
| folder             | `/opt/gateway-acme`, root's, 755             |
| home               | `/opt/gateway-acme/home`, the account's, 700 |
| state (`GW_STATE`) | `/opt/gateway-acme/home/state`               |
| logs               | `/opt/gateway-acme/home/logs`                |
| VM's launchd job   | `io.recursica.gateway-acme-colima`           |
| Colima profile     | `gw`, short for its socket paths             |
| containers         | `cc-litellm-acme` and `cc-gateway-acme`      |

Install or update it from root's kit checkout, from the owner's account, with a Node only root can change:

```bash
sudo SITE=/path/to/site.json GATEWAY_NODE=/opt/node/bin/node circlechat/gateway/install-tenant.sh
```

For a sealed stack, `gateway/install-sealed.sh` takes the same `SITE` and `GATEWAY_NODE`, and runs `install-tenant.sh`. Run that way, the install refuses a site.json that isn't sealed.

The script refuses the cluster's own stack's site.json, and a stack without `site.gateway_local_port`, before it changes anything. It then makes the account and the folders, writes the kit's own `litellm.yaml` and `gateway.json` and the router's code into the home folder, starts the VM and its launchd job, and starts LiteLLM and the router. At the end it runs `gateway/check.sh`, which checks that:

- the router answers `/health` on `127.0.0.1:<port>`, and refuses a request with no gateway key;
- the router answers on no other address of the Mac, Tailscale's included;
- the owner can list neither the home folder, the logs nor the state folder, and can't read the spend log;
- each line of the spend log holds only the count and timing fields.

**What the owner's account can't see.** Every file of the gateway sits in the home folder, which only the gateway's account and root can open: the requests in flight, the keys, the settings and the spend log. The VM is the gateway account's, so the owner's Docker can't reach its containers. Nothing of the gateway is in the owner's home. The stack's folder keeps only what the kit renders from site.json, as for any stack.

**A stack that isn't sealed may reach Kev.** A program's `gateway.kev` lists Kev's computers, as on the cluster's own stack ("A program that drives an agent"). The router in the gateway's VM reaches a Mac control computer's engine at `host.docker.internal`. The script copies `KEV_ENGINE_KEY` from the cluster's own `.env` into `state/kev-engine.key`, reading the `.env` as the owner, and the router sends that key to the engine. Run the script again after a `KEV_ENGINE_KEY` rotation: the secrets helper writes only the cluster's own gateway's copy. A stack with no `gateway.kev` keeps no copy of the key.

**A stack that isn't sealed may keep Kev labels, and the labels stay in the stack.** A program's entry may name `kev_labels`, and the stack leaves `data.repo` out. No push job sends the labels: the cluster's hourly push reads only the cluster's own site.json. So nothing of the stack reaches Kev's training. Whether a demo's labels may ever feed training is an open decision. `svcKevLabelsErrors` in `kit/render.mjs` holds the rule, `TENANT_KEV_LABELS_STAY`.

**The running gateway needs no network.** The router imports only Node's own modules, so `gateway/package.json` lists no package, and the container starts with `node router.mjs` alone. LiteLLM reads its model price list from its image. The first install pulls both images from their registries, so it needs the network once. The script records each image's digest in `/opt/gateway-<tenant>/images.lock`, and every later install uses the same digest. There is no port on Tailscale: the stack runs no port jobs on other computers. LiteLLM reaches the Mac's Ollama at `host.docker.internal`, as every stack's gateway does.

**The agents' gateway keys go in the gateway's own state folder.** `rc-sync.sh` and `rc-service.sh` write each agent's and each program's gateway key in the folder `GW_STATE` names. For such a stack, `setup-host.sh` passes the state folder from the table. A person who runs either script by hand passes it too:

```bash
sudo OWNER=$(id -un) GW_STATE=/opt/gateway-acme/home/state CC_DIR=... SITE=... circlechat/rc-service.sh
```

### A health report's usage export

**A program that writes a health note on the cluster gets each day's usage in its own folder.** The program's account can't read the spend log or the cluster agent's files, because the stack's folder and `/var/lib/agent-cluster` are closed to it. Set `"health_report": true` on the program's entry in `recursicachat.services`, with `account` and `state`:

```json
{
  "name": "example-reporter",
  "account": "_example",
  "file": "/opt/example/run/example-reporter.gateway-key",
  "job": "io.example.reporter",
  "state": "/opt/example/home/state",
  "health_report": true,
  "gateway": { "routes": ["judge"], "max_parallel": 2, "daily_requests": 500 }
}
```

The config check refuses a `health_report` that is not `true` or `false`, and `true` without `state` or `account`.

**Every 5 minutes, the cluster agent on the control computer takes a usage sample** (`cluster/usage.mjs`). Each sample is one JSON line in `/var/lib/agent-cluster/usage/samples-<day>.jsonl`, the day in the cluster's time zone:

```json
{
  "time": "2026-11-22T12:00:00.000Z",
  "vms": [
    {
      "profile": "default",
      "status": "Running",
      "memory_gb": 64,
      "used_gb": 23.4
    }
  ],
  "models": [
    {
      "name": "large-model:1b",
      "size_gb": 66.1,
      "expires_at": "2026-11-22T12:05:00.000Z"
    }
  ]
}
```

- `vms`: each Docker VM in the cluster's own Colima folder, `~/.colima`, and never the VM in a client stack's disk image. Then each environment's VM: the RecursicaChat server's, each Forgejo's and each sealed stack's gateway. The restart steps in "Updates" say how the kit finds each environment's VM. `memory_gb` is the VM's size from `colima list`, and `used_gb` is MemTotal less MemAvailable from the VM's `/proc/meminfo`. A stopped VM, or an `ssh` that fails, has `used_gb` null. A sealed stack's gateway always has `used_gb` null: the sampler runs no command inside a sealed VM, and records only what `colima list` reports from outside. `vms` is null when `colima list` fails in `~/.colima`, and on a computer that isn't a Mac.
- `job`: on an environment's VM only, the VM's launchd job, such as `io.recursica.recursicachat-colima`. A sealed stack's gateway is `io.recursica.gateway-colima`, with the client's tenant left out, because the samples are copied into other programs' folders. An environment whose `colima list` fails is left out of the sample.
- `models`: each model the control computer's Ollama holds loaded, from Ollama's `/api/ps`, with the time Ollama unloads it, or null. `models` is null when Ollama doesn't answer within 5 seconds.
- A GB is 1024³ bytes, rounded to one decimal.

**Each hour, the updater on the control computer copies each finished day into the program's folder** (`cluster/usage-export.mjs`). A day runs from midnight to midnight in the cluster's time zone. The updater checks the last 3 finished days, so a computer that was off catches up. `<state>/usage/<day>/` gets:

- `spend.jsonl`: the spend log's lines whose `time` falls on the day, as the gateway wrote them. A line without a readable time is left out.
- `samples.jsonl`: the day's usage samples, or an empty file.
- `limits.json`: `timezone`, `day`, and the settings at the time of the copy:
  - `keys`: each gateway handle, such as `svc-example-reporter`, with `routes`, `max_parallel` and `daily_requests`, null when the handle has none.
  - `routes`: site.json's `routes`, each with its models.
  - `models`: each cluster model, `<node>/<server>/<model id>`, with `model`, `memory_gb`, `keep_alive` and `context_length` (the model's own, else its server's, else null), `server_parallel` and `server_max_loaded_models`.
  - `nodes`: each computer's `model_memory_gb`.
- `done`: an empty file, written last. A day with `done` is complete and is never written again.

The updater writes as the program's account, never as root, so a link in the program's folder can't send root's writes elsewhere. Each folder is mode 700, and each file is mode 600 and takes its place in one step. The program's account reads only its own folder. No file holds a key, a prompt or an answer. The sample files and the day folders are kept for 15 days.

**The morning summary adds the program's note on yesterday.** The program writes `<state>/health-note.json` before 07:00 in the cluster's time zone:

```json
{ "day": "2026-11-22", "text": "One line or a short paragraph on the day." }
```

The summary adds a blank line, `*Note from <name> for <day>:*` and the text. The text is cut to 1,500 characters. Each `<` and `>` becomes `‹` and `›`, so no mention, channel ping or link in the note pings anyone. A note on another day, a file changed more than 36 hours ago, a link in the file's place, or a file that doesn't parse adds nothing. A control computer with no backup jobs posts the note alone.

### The key check

**The test restores run the key check, `circlechat/gateway/key-check.mjs`.** The check fails when a cloud key is in a backup. The check finds a key by the exact values in `model-keys.env` and by the shapes of the providers' keys. The report names each place and the kind of key, never the key. Remove each key the check finds, and rotate the key in the provider's console.

**A private key counts only with its body.** The check finds a private key in PEM form, such as a GitHub App's, by a `-----BEGIN … PRIVATE KEY-----` line followed by at least 40 base64 characters of key body. The body's lines may be split by real line breaks or by `\n`, as in an `.env` file, JSON or a database dump. A key with no END line, such as one cut off in a log, still counts. The BEGIN line alone does not: code and help text name it too. npm's help for its `key` setting shows `-----BEGIN PRIVATE KEY-----\nXXXX\nXXXX\n-----END PRIVATE KEY-----`, and Node's compile cache holds that text after npm runs. The compile cache stays in the scan, so a cache built from code that holds a real key is still caught. A GitHub App's key is also found by the exact first line of its body, with or without the PEM lines.

## Backups

**Two nightly backups keep the stack's data, each encrypted on the computer before the backup leaves the computer.** "The RecursicaChat 2.0 server's service, backup and restore test" describes the server's own backup, and "The stack's own files: site.json and the workspace" describes the backup of `site.json` and the workspace. restic encrypts each backup, and rclone uploads each backup to the backup remote. Both tools are open source.

1. **Install restic and rclone** on the stack's control computer: `sudo apt install restic rclone` on Linux, or `brew install restic rclone` on a Mac. The owner's account uses rclone to set up the remote. On a Mac, the RecursicaChat server's backups never run Homebrew's copies: `recursicachat/install.sh` installs root's pinned copies in `/opt/recursica-tools/bin` ("The kit checkout" describes the copies).
2. **Create a Google Drive folder for the backups,** such as `agent-backups`.
3. **Set up an rclone remote** for the folder with `rclone config`, as the account that owns the stacks. Pick Google Drive, the `drive.file` scope, and the folder's ID as the root folder. With the `drive.file` scope, rclone reaches only the files rclone creates.
4. **Add a `backup` block to site.json:**

   ```json
   "backup": { "remote": "gdrive-backups:agent-backups" }
   ```

   `backup.time` set the time of CircleChat 1.x's backup. Nothing reads `backup.time` now.

On a Mac, launchd gives a job no `HOME`. Each job that runs as root, such as a backup and a test restore, gets `HOME=/var/root`, root's home folder. restic keeps the restic cache there.

**CircleChat 1.x's backup is gone.** The `backup` and `restore-test` jobs read 1.x's database, file store and agent homes. A held step in `setup-host.sh` removes both jobs, as "A kit that follows main" describes. 1.x's last backup stays in the backup remote until someone deletes the backup.

## Security services

`~/recursica-knowledge/circlechat/cluster/install-cluster.sh <computer>` installs the security services on one computer. Run the script on each computer, after `setup-host.sh` or `setup-node.sh`. The script installs seven parts:

- **Firewall rules:** each new incoming connection is refused, except from the computer itself, Tailscale, Docker's internal networks and allowed sources. The rules load at every start-up. On macOS the guard's rules sit in the `agentguard` anchor, and they apply only while the main pf rules use that anchor. A macOS update replaces `/etc/pf.conf` with Apple's own, which doesn't use it, so each start-up builds the main rules again from `/etc/pf.conf` with `firewall/pf-main.sh`. Each minute the guard checks that the main rules use the anchor, and posts one loud alert when they don't. On Linux, the rules delete the `agentguard` table and make the table again, which empties the blocked and allowed sets. So `install-cluster.sh` and the start-up job load the rules with `firewall/nft-load.sh`, which adds each set's addresses back in the same `nft -f`, and a rerun unblocks nothing. The start-up job runs a root-owned copy in `/var/lib/agent-cluster`, made when a person applies the firewall rules, so a kit update changes it only then. The firewall keeps the blocked and allowed addresses in memory only, so a restart empties both lists. The guard writes each list to a root-only file, `/var/lib/agent-cluster/blocked-sources.json` and `allowed-sources.json`, whenever the guard blocks or allows an address. After the rules, `install-cluster.sh` and the start-up job load both files with `/var/lib/agent-cluster/lists.mjs`, a root-owned copy of `cluster/firewall/lists.mjs` made in the same held step, never the kit checkout's file. The copy imports nothing from the kit, only node's own modules. The loader sits in `firewall/`, so the update job holds a change to the loader and posts it as a network change, with `install-cluster.sh` to run by hand. An entry that isn't an address is skipped with one log line, and the other entries still load. On Windows, run `circlechat/cluster/windows/install-windows-guard.ps1` once in an Administrator PowerShell, after Tailscale is up.
- **Decoys:** OpenCanary runs a fake SSH login, FTP server and web page on ports 2222, 2121 and 8088. Nobody legitimate touches a decoy, so any touch starts a lockdown. The fake SSH login's host keys live in `/var/lib/opencanary`, a folder only root reads, each key mode 600. `install-cluster.sh` moves keys an earlier install left in `/var/tmp` (`cluster/canary-keys.sh`), so the decoy keeps the decoy's fingerprint.
- **The cluster agent:** each minute, the agent checks incoming connections, the decoys and the other computers' stacks. The agent also runs each scheduled reboot.
- **The update job,** hourly: one job for every kind of update.
- **The Slack app,** on the control computer only.
- **The nightly security check,** on the control Mac only ("The nightly security check").
- **The gateway health check,** hourly, on the control Mac only ("The gateway health check").

### Firewall rules on a Mac and on Windows

**On a Mac, pf filters loopback (`lo0`) inside the `agentguard` anchor.** Loopback carries the traffic between programs on the Mac, and the Mac's traffic to its own addresses, such as its Tailscale address. Two kinds of rule guard it:

- **A port kept to one account.** Only that account may listen on the port. pf looks up the socket that receives each packet, so a program of another account that takes the port first gets nothing, and its client is refused at once. That stops a program from posing as a service, such as another stack's gateway, to read what the service's clients send.
- **An account kept to loopback.** The account's TCP and UDP traffic passes only on loopback. A service's own account, kept to loopback, can reach the Mac's other services and the kit's outgoing filter, and nothing outside. pf knows a packet's account only for TCP and UDP, so ICMP stays open.

Every other loopback packet passes, with no state. pf keeps no record of a loopback connection, so a connection opened before the rules load, such as Colima's ssh link from the Mac into the VM, keeps working. An earlier version skipped loopback with `set skip on lo0` in `/etc/pf.conf` for that reason. `install-cluster.sh` now removes the line, and loads the anchor before the main rules, so loopback is never refused in between.

Each service that needs a rule writes one file in `/etc/agent-cluster/loopback.d`, with one rule per line:

```
# /etc/agent-cluster/loopback.d/models.conf
listen 11434 _recursicaollama   # only this account listens on port 11434
local _stackchat                # this account connects only over loopback
```

The folder and each file must be root's alone: owned by root, with no write bit for the group or other accounts. `install-cluster.sh` makes the folder. `firewall/rules.sh` reads the files with `firewall/loopback.mjs` and puts the rules in place of `@LOOPBACK@` in `pf-base.conf` and `pf-lockdown.conf`, so a lockdown keeps them. A file that isn't root's alone, a rule that doesn't parse, an account the Mac doesn't have, or one port with two accounts stops the setup, and nothing loads. The rules load with the firewall step, so a new file takes effect when a person runs `install-cluster.sh`. The update job holds that step. The step writes `pf-base.conf` and `pf-lockdown.conf`, then `firewall/anchor-load.mjs` compares the `agentguard` anchor's loaded rules with the file and loads the file only when they differ. During a lockdown it loads `pf-lockdown.conf`, so a rerun never ends the lockdown. While a `pf-apply-tailnet.sh` apply is pending it loads nothing, and says so. Before this, a rerun whose start-up job hadn't changed wrote the files and loaded nothing until the next start-up. Linux and Windows have no such rules: nftables can't match the account that listens.

**On a Mac, a Tailscale address passes from Tailscale's interface, whatever its number.** Tailscale takes the first free `utun` number at each start, and macOS has no interface groups. A rule that names `utun` interfaces can miss Tailscale's interface after a restart, and pf then refuses every connection over Tailscale, remote access too. So `pf-base.conf` and `pf-lockdown.conf` work the other way round, in two steps:

1. A packet that claims a Tailscale address, `100.64.0.0/10` or `fd7a:115c:a1e0::/48`, on a physical interface is refused: `block in log quick on $physical_if inet from 100.64.0.0/10`. Such a packet is a forged source from the office network.
2. Tailscale's addresses then pass with no interface named: `pass in quick inet from 100.64.0.0/10`. Only a virtual interface, such as Tailscale's `utun` interface or another VPN's, can still carry a Tailscale address.

pf has no wildcard for interface names, so `physical_if` lists the names: `en0` to `en31` for Ethernet, Wi-Fi and each Thunderbolt or USB port and adapter, `bridge0` to `bridge7` for Thunderbolt Bridge, `bridge100` to `bridge107` for the bridges that macOS's virtual-machine networking makes, `awdl0` and `llw0` for Wi-Fi's peer-to-peer links, such as AirDrop's, and `ap1` for Wi-Fi's access-point interface. A Mac numbers its ports past `en10` already, so the list leaves room. pf takes a rule for an interface the Mac doesn't have. The blocked table and the rule for RustDesk's direct-address ports come before both steps.

**On Windows and Linux, a Tailscale address passes only on Tailscale's interface.** The office network can send a packet that claims a Tailscale address. A rule that checks only the address lets that packet in, so each rule names Tailscale's interface too:

| Computer | Tailscale's interface                                | Rule                                                                                                 |
| -------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Windows  | The `Tailscale` adapter                              | "AgentGuard: Tailscale peers" names the `Tailscale` adapter                                          |
| WSL      | No adapter: a Hyper-V firewall rule takes no adapter | "AgentGuard: Tailscale peers to WSL" takes the computer's own Tailscale addresses as local addresses |
| Linux    | `tailscale0`                                         | `iifname != "tailscale0" ip saddr 100.64.0.0/10 drop`, before the Tailscale accepts                  |

On Windows, Windows accepts a packet for a Tailscale address only on the Tailscale adapter. Rerun `install-windows-guard.ps1` after the computer's Tailscale address changes. On Linux, the nftables rules refuse a Tailscale address on every interface but `tailscale0`, in the input chain and in the forward chain that Docker's published ports use, then pass the address. In WSL the nftables rules check only the address: Tailscale runs on Windows, and its packets reach WSL on a mirrored interface, never on `tailscale0`.

**In WSL with mirrored networking, loopback traffic arrives on `loopback0`, not on `lo`.** WSL sends `127.0.0.1` and `::1` through `loopback0`, by way of Windows' own loopback. Windows' loopback traffic, such as `tailscale serve`, arrives on `loopback0` too. So the nftables rules accept `loopback0` right after `lo`, and only from `127.0.0.0/8` and `::1`. Every kit service on `127.0.0.1` needs the rule in WSL, such as RustDesk's console, the job runner and the cluster agent. CircleChat and the app preview behind `tailscale serve` need the rule too. The lockdown rules let the same loopback traffic leave on `loopback0`. Without the rule, a connection to `127.0.0.1` in WSL times out, and `tailscale serve` answers 502.

### Loading a Mac's new firewall rules with an automatic undo

**`circlechat/cluster/firewall/pf-apply-tailnet.sh` loads the Mac's new pf rules, and puts the old rules back after 5 minutes unless confirmed.** A mistake in the rules can cut off a remote operator, so the script never loads rules with no way back. Rerunning `install-cluster.sh` loads the same rules with no undo. Run the script on the Mac, as root, from a RustDesk or SSH session over Tailscale:

```bash
sudo ~/recursica-knowledge/circlechat/cluster/firewall/pf-apply-tailnet.sh
```

The script reads the cluster's `site.json` where `install-cluster.sh` reads it: `SITE_FILE` in `/etc/agent-cluster.conf` when set, else `~/recursica-stack/site.json`, or `~/circlechat/site.json` on a computer a person has not moved yet (`kit/stack-paths.sh`). The owner's home comes from `/etc/agent-cluster.conf`. `--site <site.json>` names another file. The script prints one line for each step:

```text
Rendered the new rules from <kit>/circlechat/cluster/firewall with <owner home>/recursica-stack/site.json.
Checked the new base and lockdown rules with pfctl -n: both parse.
The change to the base rules:
  <the diff between the installed rules and the new rules>
Saved the undo copy: /var/lib/agent-cluster/pf-apply/old-base.conf.
Armed the undo: the launchd job io.recursica.pf-apply-undo puts the old rules back at 14:05.
Loaded the new rules into the agentguard anchor. The installed rules stay the old ones until --confirm.
Next: open a NEW RustDesk or SSH session over Tailscale, and in that session run: sudo <kit>/circlechat/cluster/firewall/pf-apply-tailnet.sh --confirm
With no --confirm by 14:05, the old rules come back.
```

Then open a new RustDesk or SSH session over Tailscale. A new session that connects proves the new rules let Tailscale in. In the new session, run:

```bash
sudo ~/recursica-knowledge/circlechat/cluster/firewall/pf-apply-tailnet.sh --confirm
```

```text
This session comes from <Tailscale address>, a Tailscale address.
Cancelled the undo job io.recursica.pf-apply-undo.
Installed the new rules as /var/lib/agent-cluster/pf-base.conf and /var/lib/agent-cluster/pf-lockdown.conf. The boot job loads the new base rules at each start-up.
Confirmed. The old rules stay in /var/lib/agent-cluster/pf-apply.last/old-base.conf.
```

In a RustDesk session's terminal, the first line reads "This session has no SSH address: a terminal on the Mac's own screen, such as RustDesk's." `--confirm` refuses an SSH session from outside `100.64.0.0/10` and `fd7a:115c:a1e0::/48`, and refuses the SSH session that ran the apply.

**With no `--confirm` in 5 minutes, the old rules come back.** The undo job loads the undo copy back into the `agentguard` anchor, adds one line to `/var/lib/agent-cluster/pf-apply.log`, and deletes the job's plist. A launchd job runs the undo, so the undo runs after the terminal, the SSH session or the RustDesk session closes. A lost remote session reconnects over Tailscale once the old rules are back.

- **A restart before `--confirm` comes back with the old rules.** Until `--confirm`, `/var/lib/agent-cluster/pf-base.conf` stays the old file, and the boot job loads that file.
- **The script never fights the guard.** The script refuses to apply during a lockdown. During the 5 minutes, the guard's cut-off loads the lockdown rules, and the guard's release loads the installed, old base rules. After either load, the undo leaves the anchor as the guard set the anchor, and `--confirm` refuses.
- **The blocked and allowed addresses stay.** A load keeps the anchor's tables, so the script never touches the blocked or allowed addresses.

`--status` shows a pending apply: the undo's time, whether the anchor holds the new rules, and whether the undo job is loaded. `--undo` puts the old rules back at once. The script refuses a second apply while one is pending.

### Remote access

**Reach each computer only through Tailscale, with RustDesk.** RustDesk is an open-source remote desktop for Linux, macOS and Windows. A cluster with the RustDesk server below connects every computer through that server. Until then, set each computer's RustDesk this way:

- Turn on "Direct IP access", so connections go straight from computer to computer over Tailscale.
- Set the ID server to `127.0.0.1`, so RustDesk never contacts RustDesk's public servers.
- Set a permanent password, and turn on RustDesk's two-factor sign-in.

The firewall rules let RustDesk's port open only to Tailscale addresses. A RustDesk connection from the office network starts a lockdown.

### The RustDesk server

**One computer can run RustDesk Server Pro for the whole cluster, reachable only over Tailscale.** People then sign in to RustDesk with Google, each with their own Google two-factor, and every session runs through the server's relay. The server is Pro's two programs, `hbbs` (the ID server and the web console) and `hbbr` (the relay), in Docker, from one image pinned by digest. Both keep the server's key in one volume. `hbbs` makes the key on the first start. `hbbr` starts only once the key exists. Without the key, `hbbr` runs as a public relay that any client may use. `setup-rustdesk.sh` stops the server when `hbbr`'s log says "PUBLIC RELAY MODE". `hbbs` names the relay, `<Tailscale address>:21117`, with `-r`, so each client gets the relay's address from `hbbs`.

**`hbbs` and `hbbr` run in the host's network, because RustDesk's license needs host networking.** On Docker's own network, each new container counts as a new machine. The kit recreates both containers at each new image or Compose change. The license then failed each time, and `hbbr`'s log said "License already in use by another machine". In the host's network, each RustDesk port listens on every address of the computer. The three firewalls below are the guard on each port.

| Port            | What it is                                | Who reaches the port                                                             |
| --------------- | ----------------------------------------- | -------------------------------------------------------------------------------- |
| 21114/tcp       | The web console and its API               | Tailscale and loopback. `tailscale serve` gives the console HTTPS on 443         |
| 21115/tcp       | The NAT type test                         | Tailscale and loopback                                                           |
| 21116/tcp + udp | ID registration and requests              | Tailscale and loopback                                                           |
| 21117/tcp       | The relay                                 | Tailscale and loopback                                                           |
| 21118, 21119    | RustDesk's web client                     | Tailscale and loopback. Nobody once `remote_access.direct_ip` is false           |
| 21120           | Direct IP access on the server's computer | Tailscale, as for any other port. Nobody once `remote_access.direct_ip` is false |

**Run the server on Linux, or on Windows in WSL with mirrored networking.** On a Mac, Docker runs in Colima's VM. The VM's network holds no Tailscale address of the Mac, so the host's network in Colima is the wrong network. The config check refuses a `rustdesk` block on a Mac. In WSL with mirrored networking, WSL shares Windows' addresses, Tailscale's included.

**Three firewalls refuse TCP 21114 to 21119 and UDP 21116 from every source except Tailscale and loopback:**

- **nftables**, on Linux and in WSL: the input chain and the forward chain refuse the ports. No agent container and no allowed source reaches the server.
- **Windows Firewall and the Hyper-V firewall**, on Windows: `install-windows-guard.ps1 -RustDeskServer` adds block rules for TCP 21114 to 21119 and UDP 21116. The rules block every address outside Tailscale and loopback. A block rule wins over every allow rule. Loopback stays open, because Tailscale on Windows reaches the console in WSL at `127.0.0.1`.

**The rules cover the web client's ports, 21118 and 21119, too.** In the host's network, `hbbs` and `hbbr` open both ports on every address.

**The server's computer keeps 21118 and 21119 free for `hbbs` and `hbbr`.** `hbbs` opens its port plus 2, 21118, and `hbbr` opens its port plus 2, 21119. Neither program can move the port or turn the port off. Each program stops when the port is taken. A RustDesk client's direct IP access uses 21118 by default. WSL in mirrored networking shares each port with Windows. So the server and the computer's own client can't both use 21118. `setup-rustdesk.sh` refuses to start the server on any of these:

- A program other than `hbbs` or `hbbr` listens on 21118 or 21119, in Linux or in Windows.
- The computer's RustDesk client has direct IP access on 21118 or 21119. The script reads the client's `RustDesk2.toml`: the signed-in user's and the RustDesk service's.
- WSL can't read Windows' listeners on the ports.

A computer with direct IP access can still run the server. Set the client's `direct-access-port` to 21120. Or turn off direct IP access on that client. Once `remote_access.direct_ip` is false, the firewalls refuse 21118 to 21120. A client's direct access on any other port stays open.

**`setup-rustdesk.sh` starts the server only when each of the three firewalls holds the RustDesk rule.** The script reads each rule and checks the ports, the action and that the rule is on. nftables may print a set's members in another order, so the script compares each set by the set's members. A firewall whose rules can't be read also stops the setup, with a message that names the firewall. Reading the Windows Firewall and Hyper-V firewall rules from WSL needs no admin rights.

**Tailscale's access rules decide which tailnet devices reach the ports.** `circlechat/rustdesk/tailnet-policy.example.hujson` holds the rules to add to the tailnet's policy file. The kit never changes the policy file.

**Set it up in this order.** Each step's command runs on the server's computer, except the policy change.

1. In site.json, give the computer a `rustdesk` block, and set the computer's `address` to its Tailscale IPv4 address:

   ```json
   "rustdesk": {
     "image": "docker.io/rustdesk/rustdesk-server-pro@sha256:<digest>",
     "console_host": "machine-2.example.ts.net",
     "backup_time": "03:30"
   }
   ```

   `image` must name the digest: the config check refuses a tag alone. Read the digest of the release to run from Docker Hub. A new release is a site.json change, after the release has been out for 7 days. `backup_time` is the nightly backup's time, 03:30 when unset. site.json also needs `backup.remote`.

2. Add `RUSTDESK_RESTIC_PASSWORD` to the cluster's GitHub environment: a new random secret, used only for this backup. Run the "Deploy secrets" workflow for the computer. The secrets helper writes the secret to the computer's `~/.recursica-node.env` only. The computer then holds no key to the stack's other backups.
3. On Windows, in an Administrator PowerShell: `install-windows-guard.ps1 -RustDeskServer`. To see the rules first, with no change, run the same command with `-DryRun`. Then run `install-wsl-boot.ps1 -RustDeskServer` the same way, as "WSL at boot on Windows" describes, and restart WSL at a planned time.
4. `install-cluster.sh <computer>`, for the nftables rules.
5. `setup-node.sh <computer>`. The setup runs `circlechat/rustdesk/setup-rustdesk.sh`, which stops before the server starts on any of these:

   - WSL networking is not mirrored.
   - A firewall lacks the RustDesk rule.
   - The web client's ports, 21118 and 21119, would break the computer's direct IP access.
   - The node's address is not the computer's Tailscale address.
   - The backup's secret is missing.

   The script then starts the server, checks that each port listens, runs `tailscale serve --bg --https=443 http://127.0.0.1:21114`, and checks that Funnel is off. The script checks that the console answers on `127.0.0.1:21114`, and only then installs the nightly backup and reports success. On Windows, `tailscale serve` may need an Administrator PowerShell; the setup prints the command.

6. Add the access rules from `tailnet-policy.example.hujson` to the tailnet's policy file.
7. Run the first backup, and check that it holds the key: `sudo systemctl start rustdesk-backup.service`.
8. Open the console at `https://<console_host>` from an admin's device. Change the default admin password, and turn on two-factor sign-in for that account. Keep it as the one local account, for when Google sign-in fails.
9. Enter the license in the console's settings. A Pro license is bound to the machine that activates the license.
10. Add Google as the OIDC provider in the console, with a Google OAuth client of type Internal. Use the redirect address the console shows. Internal limits sign-in to the Google Workspace's own accounts. Enforce 2-Step Verification in the Workspace's admin console, so every account has two-factor.
11. Point every RustDesk client at the server. Use the console's strategy settings or a custom client: the ID server and the relay at the computer's Tailscale address, the API server at `https://<console_host>`, and the key from the console. Lock these settings on each client: "Direct IP access" off (`direct-server`), always relay (`force-always-relay`), and no changes on the device.
12. Once every computer uses the server, set `"remote_access": { "direct_ip": false }` in site.json. Run `install-cluster.sh` on each computer, and `install-windows-guard.ps1 -BlockRustDeskDirect` on each Windows computer. Each firewall then refuses RustDesk's direct-address ports, 21118 to 21120, over TCP and UDP, from everywhere. A client's direct IP access uses 21118 by default, and 21120 on the server's computer. Before the change, check that no client's `RustDesk2.toml` sets `direct-access-port` to another port.

**The backup runs each night as root, from `circlechat/rustdesk/backup-rustdesk.sh`.** The containers pause for the copy, so the database is copied whole, and each connection stays open. restic encrypts the copy with `RUSTDESK_RESTIC_PASSWORD` and sends it to `<backup.remote>/<stack>-rustdesk`. The backup checks that the copy holds the server's key, `id_ed25519`, and posts in Slack when any step fails. A lost key means every client must be set up again.

**Each run backs up the same file, `/var/lib/rustdesk-backup/rustdesk.tgz`.** restic groups snapshots by computer and path. One fixed path puts every run in one group, and each new snapshot builds on the snapshot before. The run deletes the file afterward, because the file holds the server's key. After each backup, restic keeps one snapshot for each of the last 7 days, 4 weeks and 6 months. restic removes every other snapshot. The keep policy groups snapshots by computer and tag, not by path. The policy then also covers the snapshots from before the fixed path. Each of those snapshots came from a new temp folder and sat in a separate group. So the policy never removed an old snapshot.

**The server's own computer needs `hostAddressLoopback` in WSL.** The computer's own RustDesk client runs on Windows, and reaches the server at the computer's Tailscale address. In mirrored networking, WSL holds the same address. So WSL keeps each reply from the server, and the reply never reaches Windows. The client shows online in the console, and a connection to the client by ID fails with "Failed to connect via rendezvous server". `hostAddressLoopback=true` sends that traffic through Windows and back, the way mirrored networking already sends `127.0.0.1`. The three firewalls stay unchanged. A second address for the client, such as `127.0.0.1`, can't work. A client gives a controller the client's own relay address, and the controller dials that address.

**Move the license once to the server in the host's network.** A server that ran on Docker's own network holds the license for an old container. In RustDesk's license portal, move the license to the new server, then enter the license in the console again. After the move, a new container in the host's network keeps the license.

**A restore test proves the backup each month.** On the 1st, one hour after the backup, root runs `circlechat/rustdesk/restore-test-rustdesk.sh`. The test restores the newest snapshot into a temp folder only root opens. The test then checks four facts:

- The archive holds the server's key pair, `id_ed25519` and `id_ed25519.pub`, and the public key belongs to the private key.
- The archive holds the server's database, `db.sqlite3` or `db_v2.sqlite3`, as a SQLite file.
- The restored public key matches the public key of the running server, `rustdesk-hbbs`. The test compares the fingerprints of the two keys.
- The newest snapshot is under 2 days old.

The test posts pass or fail in the cluster's Slack channel, with the date of the newest snapshot. A pass also gives the fingerprint of the public key. The test never prints a key, and deletes the restored files at the end, after a failure too. The test only reads the backup repository. To run the test by hand:

```sh
sudo systemctl start rustdesk-restore-test.service && sudo journalctl -u rustdesk-restore-test -n 20
```

**To restore,** restore the newest snapshot with that password, and unpack `rustdesk.tgz` into the `rustdesk_data` volume before the server starts. In the restore folder, the archive sits at `var/lib/rustdesk-backup/rustdesk.tgz`.

**Tagging a device changes who owns it.** A device with a tag belongs to the tag, not to a person, so rules that name a person or a group no longer apply to it. Tag only the computers the cluster owns. A person's own laptop or phone stays untagged; a rule that names the person's group reaches it instead. A computer that already has a tag, such as `tag:cluster`, keeps every tag it has: add the new tag next to the old one in the admin console. `tailscale up --advertise-tags` with only the new tag removes the old tag, and every rule for the old tag with it.

### Lockdown

An incoming connection that no rule allows, or a touch on a decoy, starts a lockdown. A connection is incoming when a listener holds the computer's side of it: the same port, on the same address or on every address. The port alone is not enough. An outgoing connection's temporary port can equal the port a listener holds on another address, such as Tailscale's listener on the tailnet address. The lockdown runs these steps:

1. The computer seals first: each client stack's disk image closes, and each secrets file becomes unreadable.
2. For 10 minutes, tcpdump records the source's packets. A snapshot records the connections, programs, signed-in users and sign-in logs, and a lookup records the source's network owner and country.
3. Slack gets the alert, with five buttons: "Cut off now", "Keep watching 30 min", "Shut down", "Release lockdown" and "Allow this source".
4. After 10 minutes, the computer cuts off every connection except Tailscale and HTTPS on port 443. The guard loads the lockdown rules, blocks each source, and then reads the firewall back. When the lockdown rules or a blocked source aren't in place, the cut-off counts as failed, never as done. Slack gets one loud alert with the reason and three buttons: "Cut off now", "Shut down" and "Release lockdown". The computer stays sealed, and the guard tries again each minute.
5. Each evidence file gets a SHA-256 fingerprint and a UTC time in `manifest.json`. The evidence is encrypted to `security.evidence_recipient`, an age public key, and uploaded to the backups remote. The private key stays in the password manager.

"Release lockdown" and "Allow this source" need a 6-digit authenticator code. Three wrong codes lock both buttons for an hour. The guard records only traffic to the cluster's own computers, and never acts against the source.

### The gateway health check

**Each hour, the control Mac checks that the cluster's model gateway answers** (`cluster/gateway-health.mjs`). A root job, `cluster-gateway-health`, runs the check from root's copy of the kit. `install-cluster.sh` installs the job on the control Mac only. Each run does two things:

1. **The containers.** `cc-gateway` and `cc-litellm`, read as the owner with `docker inspect`, must both be running. A container that is restarting, has exited or is missing fails the run.
2. **One small chat request** through the gateway at `site.gateway_local_port`, with a key made only for this check. The key's handle, `svc-gateway-health`, has one route, one request at a time and 48 requests a day. Set `gateway_health: { "route": "<route>", "daily_requests": <1 to 1000> }` in the cluster's site.json to choose them. The route defaults to the first route whose every model is a cluster model. Choose a route whose model stays loaded: each request asks that model. The key is root's alone, mode 400, in `/var/lib/agent-cluster/gateway-health.key`, and a run makes a new one when the gateway no longer records it.

**Posts.** One failed run posts nothing, so a restart doesn't alert. After two failed runs in a row, the cluster's channel gets one post with the reason, and one more when the gateway answers again. The gateway reads its settings when it starts, so after the kit update that adds the handle, the key has no route until the gateway's next restart. Until then each run checks the containers and the gateway's `/health`, and the channel hears that once. Each run records its result for the morning summary ("Gateway health check"). The nightly security check fails when the job is missing or hasn't recorded a run for 4 hours.

### The nightly security check

**Each day at 05:30, the control Mac checks its own security settings** (`cluster/security-check.mjs`). A root job, `cluster-security-check`, runs the check from root's copy of the kit. `install-cluster.sh` installs the job on the control Mac only, and removes the job from every other computer. The check reads and compares. The check fixes nothing.

The check runs eight checks. Each check counts the items the check looked at. A check that looked at no item fails, so a check that silently reads nothing never passes.

1. **Root's PATH and jobs.** Each folder on root's PATH in `/etc/agent-cluster.conf`, and each folder above the folder, belongs to root, with no group or other write and no link. No LaunchDaemon that runs as root names Homebrew's folder in the job's program, arguments or PATH. Each job in `REQUIRED_JOBS`, today the hourly gateway health check, has its LaunchDaemon, runs as root and recorded a run within its interval plus 3 hours, so a health check that is gone or stopped running fails the check.
2. **Root's tools.** Each tool in `/opt/recursica-tools` matches the tool's two pins in `kit/root-tools.mjs`: the hash of the release's archive, and the hash of the installed program. Lima's pin is a hash of the whole release folder. Every file and folder there belongs to root and group wheel, with no group or other write.
3. **The firewall.** pf is on, the main rules use the `agentguard` anchor, and the anchor holds exactly the rules of `/var/lib/agent-cluster/pf-base.conf`. The lockdown rules in the anchor fail the check. `/etc/pf.conf` matches the accepted baseline, and still loads the anchor.
4. **Sealed checks.** `cluster/sealed-check.mjs` passes for each `/opt/*-environment/sealed-check.conf` ("The sealed stack check").
5. **Tailscale serve.** `tailscale serve status --json`, run by root with root's own Tailscale command, `/opt/recursica-tools/bin/tailscale`, lists only what `security.serve` in the cluster's `site.json` lists, and each environment's own Services, with the same targets. Every entry in `security.serve` must be served. Funnel must be off everywhere. The check runs that command only while it and each folder above it are root's alone, and never the owner's `tailscale`, which on a Mac is Homebrew's.
6. **Ollama and RustDesk.** The control computer's Ollama server answers that cloud is off. Neither the owner's RustDesk settings nor the copy the RustDesk service keeps in root's home turns on direct IP access (`direct-server = 'Y'`). A missing settings file is only logged. Nothing listens on ports 21118 to 21120, the ports `remote_access.direct_ip: false` keeps closed.
7. **The owner's home and sudoers.** No file or folder in the owner's home, up to 4 levels deep, belongs to root. `/etc/sudoers` and each file in `/etc/sudoers.d` match the accepted baseline: a changed, added or removed file fails. sudo sets a `secure_path`, as `sudo -V` reports it to root, and each folder in it, and each folder above, belongs to root with no group or other write.
8. **Root's copies.** `/opt/recursica-kit`, `/opt/recursica-harness-deploy`, `/opt/recursica-kev`, `/opt/recursica-ollama` and `/opt/node` belong to root, with no group or other write, and none is a link. GitHub shows the kit copy's commit as verified and on main. The harness copy's commit is on main in the harness build account's mirror. Each Kev copy's commit is on `origin/main` in the copy's own clone. The check reads only the owners and modes of Ollama's and Node's releases.

**One post in the cluster's channel each night.** The post says how many checks pass and how many items the checks covered, such as `:white_check_mark: Security check on node-a: 8 of 8 checks pass (5120 items).` A failed check adds one line for each problem. A line names a system path, a count, a port or a commit, never a file's contents or a secret. A path in the owner's home never reaches Slack, because a folder name there could name a client: the post gives the count of root's files, and root's log, `/var/lib/agent-cluster/cluster-security-check.log`, lists the paths. Only root can open that folder. The job also records the run for the morning summary, where the line "Security check" shows the last result ("Posts, results and the morning summary").

`security.serve` in `site.json` lists each entry of the cluster's own, such as RecursicaChat's, that tailscale serve may serve:

```json
"security": {
  "serve": [
    { "name": "svc:demo", "to": "http://127.0.0.1:5400/demo/" },
    { "name": "tcp:443", "to": "http://127.0.0.1:8080" },
    { "name": "tcp:4000", "to": "127.0.0.1:4001" }
  ]
}
```

An environment the harness's `deploy/environment.sh up` stands up lists its own Services in its rendered file, `/opt/<env>-environment/environment.env`: `TS_CHAT_SERVICE` and `TS_CHAT_TARGET`, and the same for `GIT` and `EXPLORER`. The check accepts those Services too, and only those:

- **The file must be root's alone to change.** The file, its folder and each folder above it must be root's, not writable by a group or other accounts, and no link. Otherwise the file declares nothing, and the check says which file and why.
- **Each Service is the environment's own,** such as `svc:<env>-chat`, or `svc:<env>-chat-temp` for its copy, to `http://127.0.0.1:<port>`. A file that names another Service declares nothing for it.
- **The target is the one the file names.** A Service served to another port fails.
- **A Service the file names and tailscale serve doesn't serve is logged, not failed.** An environment part way up serves none yet.

`/opt/cluster-environment` holds the cluster's own `site.json`, not an environment, and is skipped. A Service that neither `security.serve` nor any environment's file names still fails.

`name` is `svc:<service>` for a Tailscale Service, or `tcp:<port>` for one of the computer's own ports. `to` is the proxy's address, or the TCP forward's address. A Service on more than one port, or a port with more than one web path, lists each part as `<port> <target>` or `<path> <target>`, joined with `, `. The check's log in root's log shows each entry as the check reads the entry.

**A person accepts a change to sudoers or to `/etc/pf.conf`.** The baseline holds the hashes of the accepted files, in `/var/lib/agent-cluster/security-baseline.json`, root's alone. The nightly run never writes the file. After an intended change, such as a macOS update that replaces `/etc/pf.conf`, run:

```sh
sudo /opt/node/<version>/bin/node /opt/recursica-kit/current/circlechat/cluster/security-check.mjs --accept sudoers
sudo /opt/node/<version>/bin/node /opt/recursica-kit/current/circlechat/cluster/security-check.mjs --accept pf-conf
```

The command prints each changed, added or removed file with the old and new hash prefixes, then records the new hashes. Until the first `--accept`, the sudoers part and the `/etc/pf.conf` part fail with the command to run.

### The Slack app

1. Create a Slack app with Socket Mode on. Give the app-level token the `connections:write` scope. Give the bot the `chat:write` and `chat:write.customize` scopes. `chat:write.customize` lets each message name the computer or stack that sent it. CircleChat 1.x's notifier needed `im:write` too, and nothing needs the scope now. Invite the bot to the cluster's channel, `SLACK_CHANNEL_ID`, and to each client's channel.
2. Enroll each approver: `node circlechat/cluster/enroll.mjs <name>`, then scan the QR code with an authenticator app.
3. Add the cluster's secrets to the GitHub environment of the cluster's own stack, then deploy them to each computer:
   - `SLACK_APP_TOKEN`, `SLACK_BOT_TOKEN` and `SLACK_CHANNEL_ID`, from the Slack app.
   - `CLUSTER_TOKEN`, a new random value.
   - `APPROVERS`: Slack user IDs and names, such as `U012=person_a,U034=person_b`.
   - Each approver's `TOTP_SECRET_<NAME>`, from `enroll.mjs`.
4. Set `site.slack_channel_id` in each stack's site.json, so uptime alerts reach the stack's own channel.

**Only the control computer gets the Slack app's token and the approvers' secrets.** The deploy writes the cluster's secrets to `/etc/agent-cluster.env` on each computer:

| Secret                                                    | Computers                                                                                                          |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `SLACK_BOT_TOKEN`, `SLACK_CHANNEL_ID`, `CLUSTER_TOKEN`    | Every computer. The cluster agent, the update job and the RustDesk backup read the secrets.                        |
| `SLACK_APP_TOKEN`, `APPROVERS`, each `TOTP_SECRET_<NAME>` | The control computer only. Only the Slack app reads the secrets, and only the control computer runs the Slack app. |

An approver's TOTP secret makes valid approval codes, so the secret stays off every helper. A deploy to a helper removes each control-only line from the helper's file. The deploy's log names each removed line.

**Each Slack message names the computer or the stack that sent it.** The sender's name replaces the app's name on the message:

| Sender                                                                           | Name on the message                                                               | Icon                        |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | --------------------------- |
| The cluster agent, the Slack app's replies, the update job and the uptime checks | The computer's name in site.json, such as `machine-1`                             | The computer's `slack_icon` |
| The backups, the upgrade job and the image refresh, about a whole stack          | The stack's name: `site.tenant`, or `site.stack_name` for the cluster's own stack | The app's icon              |

`slack_icon` is an optional emoji for each computer in site.json's `nodes`, such as `:desktop_computer:`. Rerun `install-cluster.sh` on the computer after a change to `slack_icon`.

Slack shows the name and the icon only when the bot has the `chat:write.customize` scope. Without the scope, Slack ignores both and posts as the app, so nothing breaks. Add the scope in the Slack app's settings, under "OAuth & Permissions", then reinstall the app to the workspace.

### Updates

One job, `cluster-updater`, runs each hour on each computer, with one rule:

- **Recursica's own software**, on a stack with `upgrade.auto`:
  - Each new kit release, a release of the knowledge repo: only after an approver approves the release in Slack. "Kit releases" describes the approval. A new major version asks in Slack first.
  - With `updates.follow` set to `"main"`, the kit checkout on every computer follows main instead. "A kit that follows main" describes the steps.
  - With a `knowledge` block, the knowledge MCP server on the control computer serves each new verified commit on main, whatever `updates.follow` says. "The knowledge MCP server" describes the steps.
- **Everything else** (operating system packages and container images): after 7 days. A fix for a flaw on CISA's Known Exploited Vulnerabilities list goes in at once.
- **An update that needs a reboot** asks for a time in Slack: "4 a.m.", "Tonight", "Pick a time" or "Skip".
- **An update that interrupts work** waits, after its 7 days, until RecursicaChat 2.0 on the computer is quiet. "Updates that interrupt work" describes the wait.
- **macOS updates, and Windows updates that restart the computer,** are installed by a person. "macOS and Windows updates" describes the posts.

#### macOS and Windows updates

**macOS's automatic installs stay off on each Mac.** An unattended restart of a Mac with FileVault stops at the FileVault password screen, and the Mac stays down until a person types the password. So a person installs each macOS update at the Mac, then restarts with `sudo fdesetup authrestart`, which restarts once without the password screen. **Windows installs each quality update on its own** 7 days after the release, at 4 a.m., and restarts (`windows/install-windows-guard.ps1`).

The update job reads the pending updates once a day, at its first run of each day in the cluster's time zone (`cluster/os-update-notices.mjs`): `softwareupdate --list` on a Mac, and on a Windows computer the Windows Update search, from WSL. On Windows, only an update that restarts the computer counts. The job runs as root from root's copy of the kit, and installs none of these updates.

- **Each new update posts once** in the cluster's channel: the update's name and version, whether the update needs a restart, and whether the update is a security response (a Rapid Security Response or a Background Security Improvement on a Mac, a security update on Windows). A macOS update is ready 7 days after the job first sees the update, and a security response at once. A Windows post names the day Windows installs the update on its own.
- **Each post ends with what to run at the computer.** On a Mac, `sudo softwareupdate --install '<label>'` for each update, then `sudo fdesetup authrestart` when an update needs a restart. On Windows, Settings > Windows Update > Download & install all, then Restart now.
- **The morning summary repeats one short line** for each pending update, for as long as the update is pending. A computer with no backup jobs still posts the line.
- **A post holds names, versions, dates and the commands, nothing else.** Each name is cleaned first: no Slack mention, link or control character, and at most 120 characters. A label with an unusual character gets no command, and the post points to System Settings instead.
- A read that fails keeps the last list, and the next hourly run reads again. A post that fails posts again the next hour.

#### Updates that interrupt work

**Two Homebrew updates and every image pin that moves wait until RecursicaChat 2.0 on the computer is quiet.** Each one interrupts work:

| Update                  | What it interrupts                                               |
| ----------------------- | ---------------------------------------------------------------- |
| `colima`, `lima`        | The tools that run the owner's Docker VM change                  |
| An image pin that moves | `setup-host.sh --upgrade` recreates the gateway, with held steps |

Homebrew's `tailscale` and `ollama` are only the owner's own clients, so their updates install as any other. The tailscale daemon and the kit's Ollama service run copies of their own, which no Homebrew update touches.

**Quiet means no agent work.** An open web app and a person online don't count. The update job reads the server's database as root, read-only, each hour (`cluster/quiet.mjs`). Agent work is either:

- **An agent turn, running or queued:** a message waits for an agent or sits in a running turn.
- **A service's run:** a service account drives an agent, and the service has a request open. An open request is pending or taken, and not yet done or declined. The service closes the request when the service's run ends.

A request unchanged for more than a day counts as abandoned, so a service that crashed can't hold every update for good. A server too old to have service requests has no service runs. A database that can't be read counts as busy. A computer with no `recursicachat` block in site.json runs no server, and is always quiet.

**The cluster's channel, `SLACK_CHANNEL_ID`, hears about each update that waits**, with the reason. The reason names the work, up to three items: each agent, the task it works on or else the chat, and how long the item has been open, such as `@designer has a service request open on the task "Write the brief", for 2 h`. The rest are counted. A task title or a chat name is people's text, so it is cut to 60 characters, on one line, with no mention and no link. Only the cluster's own server, RecursicaChat on the cluster's own stack, is named. Slack is a cloud service, so a sealed stack, a client, demo or trial stack, and any named server get counts only, and the update job never reads their database for a name. The post goes out once, then every 24 hours while the update waits. The update installs at the first quiet hour, and the usual "Installed" post follows. Every other Homebrew update installs as before. The 7-day wait and the rule for CISA's list come first. A waiting image refresh runs again each hour, not each day.

#### A live model run

**No kit script restarts a service while a service's model run is live.** A restart cuts a long model run short. Each script below runs the check before the script changes anything (`kit/live-runs.mjs`, `live_runs_check` in `kit/lib.sh`):

| Script                                         | What the script would restart                                                                                                 |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `setup-host.sh`, every mode                    | The model gateway at least. The full setup also restarts Colima, Ollama, the knowledge server, the jobs and the agents.       |
| `setup-node.sh`                                | Each service whose unit changes: a Kev engine with `KIT_RESTART_KEV=1`, Ollama, RustDesk, the jobs' filter and jobd.          |
| `cluster/install-cluster.sh`                   | The firewall rules, the decoys, the cluster agent, the update job and the cluster's Slack app.                                |
| `knowledge-mcp.sh`                             | The knowledge server, when the server's unit changes.                                                                         |
| `rc-sync.sh`                                   | An agent, when the agent's model, sandbox or key changes. `rc-sync.sh --check` changes nothing, so the check skips `--check`. |
| The release upgrade (`cluster/root-steps.mjs`) | The gateway, through `setup-host.sh --upgrade`. The check runs before root's first step.                                      |

- **A program that runs models writes a marker while a run is live.** The marker is `/opt/recursica-runs/<service>.live`, with the service's name from site.json. The marker holds JSON: `service`, `pid`, `startedAt` (an ISO time), `what` (one line) and `host`. The program removes the marker when the run ends.
- **A marker whose process no longer runs is stale, and is ignored.** A marker from another computer counts as live, because its process can't be checked. A missing folder means no live run.
- **Each computer checks only the computer's own markers.** `setup-node.sh` runs on each computer, by hand or from the computer's own update job. On a helper computer, the check reads the helper's folder, which is usually missing. A run on the control computer that uses a helper's Ollama or Kev engine needs a marker on the helper too. Otherwise, `setup-node.sh` on the helper can restart the service under the run.
- **The check fails closed.** A folder the account can't read stops the script. So does a `.live` file that isn't a marker, and the script names the file.
- **The script prints each live run and stops.** Each line names the service, what the run does and when the run started. Wait for the run to end, or stop the run, then run the script again.
- **To restart anyway, set `RECURSICA_IGNORE_LIVE_RUNS=1`.** The script lists the live runs and goes on, and the restart cuts each run short.
- **The release upgrade waits, and never marks the release as failed.** With `upgrade.auto`, the hourly update job skips the upgrade while a run is live, and the job's log lists the runs. The next hour's job tries again. A press of "Upgrade now" posts the live runs in the stack's channel, and starts nothing. Press the button again once the run ends. With `RECURSICA_IGNORE_LIVE_RUNS=1`, the root process passes the setting and `RECURSICA_RUNS_DIR` on to the setup.
- **With `updates.follow` set to "main", each setup the update stops waits for the next commit.** The job posts the setup's last lines, the live runs among them, as for any failed setup. The stopped setup runs again with the next commit on main. To apply the commit sooner, run the setup by hand once the run ends. The hourly `rc-sync.sh` job stops too, and the next hour's sync runs again.
- **`RECURSICA_RUNS_DIR` names another folder for the markers,** such as a test's folder.

#### Kit releases

**A new kit release installs only after an approver approves the release in Slack.** The approval takes an approver and a 6-digit authenticator code.

1. Each hour, the update job on the cluster's control computer looks for a new release with the kit's first number.
2. The job posts the release once in the cluster's channel, `SLACK_CHANNEL_ID`. The post holds the version, a link to the release notes and an "Install" button.
3. An approver presses "Install" and enters an authenticator code. The Slack app sends the approval to the cluster agent on every computer in the cluster.
4. At the next hourly check, each computer installs the approved release on each stack with `upgrade.auto`.

Until an approval, every computer holds the release, and nothing installs. The job posts a reminder once a day. A newer release with no approval gets a post of its own. An approved older release still installs. The Slack app's reply names each computer that recorded the approval. A computer that did not answer missed the approval. Press "Install" again once the computer answers.

**A new major version still asks first.** The post names the version, with "Upgrade now" and "Skip this version". "Upgrade now" needs an authenticator code too, and counts as the release's approval on that computer.

**Each computer logs each approval.** Each line of `/var/lib/agent-cluster/release-approvals.log` names the release, the approver, the time and the computer. Each press of "Install" or "Upgrade now" adds a line. `release-approvals.json` in the same folder keeps the first approval of each release. Root owns both files, with mode 600.

**A run of `kit/upgrade.mjs <tag>` by hand, in a terminal, installs the release without an approval.** A run with no tag installs only an approved release.

Every other update keeps the rules above. Such updates include images, Ollama and the operating system.

#### A kit that follows main

**`updates.follow` in the cluster's own site.json picks how the kit checkout moves.** The setting has two values:

| `updates.follow`          | How the kit checkout moves                                                          |
| ------------------------- | ----------------------------------------------------------------------------------- |
| `"releases"`, the default | Only to an approved kit release, as "Kit releases" describes                        |
| `"main"`                  | To each new commit on main, on every computer, the control computer and each helper |

A helper computer hosts no stack, so with `"releases"` the update job never moves a helper's kit checkout. With `"main"`, each helper follows main too. Copy the changed site.json to `~/recursica-stack/site.json` on each computer, or to `~/circlechat/site.json` on a computer a person has not moved yet.

**With `"main"`, the update job takes six steps each hour, as root, on each computer** (`cluster/follow-main.mjs`):

1. The kit checkout's `origin` must name the kit's repo, `KIT_REPO` in `/etc/agent-cluster.conf`, as "The kit's repo" describes. The job then fetches `origin/main` into the kit checkout, as the owner. Each of the job's git commands runs with umask 022, so no file git writes is writable by the group. With no new commit, the job stops here.
2. GitHub must show each new commit as verified. One commit that GitHub doesn't verify stops the whole update, and the kit checkout stays where the checkout was. The cluster's channel, `SLACK_CHANNEL_ID`, gets one alert for each such commit.
3. The update waits until RecursicaChat 2.0 is quiet, as "Updates that interrupt work" describes. The channel hears once for each hold, with the agents and tasks it waits on, then again every 24 hours while the update waits. A newer commit on main during the same hold posts nothing more. When the update installs, its post says how long it waited. A helper runs no RecursicaChat server, so a helper never waits.
4. The kit checkout fast-forwards to the new commit. After the fast-forward, the job removes group and other write in the checkout (`chmod -R go-w`), so the next hour's kit check passes. A checkout on a release tag moves to the `main` branch first. A checkout on another branch, or with commits main lacks, stays, and the channel gets one alert.
5. The job runs each setup the change touches again, as the owner, without the setup's network steps. A change touches a setup when the change edits a kit file the setup reads. The table below lists the setups.
6. The channel gets one line with the computer, the old and new commit, and the result. A network change that waits for a person gets one post of its own.

| Setup                | Where the setup runs                                         |
| -------------------- | ------------------------------------------------------------ |
| `setup-host.sh`      | The control computer, once for each stack the computer hosts |
| `setup-node.sh`      | Each computer, for the computer's own entry in site.json     |
| `install-cluster.sh` | Each computer, for the computer's own entry in site.json     |

The job never runs `rc-deploy`. A new RecursicaChat 2.0 server still waits for `sudo rc-deploy` by hand.

**A setup runs again only when the owner has password-free sudo.** Each of the three setups calls sudo as the owner. Without password-free sudo, the channel's line names each command to run by hand. On the control computer, `setup-host.sh --upgrade` still runs, with root's own steps, as in an upgrade. The line asks for the full `setup-host.sh` only when the change adds or removes a service or a job.

#### The kit's repo

**GitHub's checks ask the kit's repo in root's own file, `/etc/agent-cluster.conf`** (`KIT_REPO`, `cluster/kit-repo.mjs`). The owner can change the kit checkout's `origin` and the stack's site.json. An `origin` at another repo could then pass GitHub's checks with that repo's own verified commits. So the update job reads the repo's name only from root's file.

- `install-cluster.sh` writes `KIT_REPO` as root, from `repos.knowledge` in site.json. Without `repos.knowledge`, the setting is `borderux/recursica-knowledge`.
- A fork on GitHub gets the fork's own repo, such as `acme/recursica-knowledge`. The fork's computers then follow the fork, and the helpers come from the fork's verified commits.
- A fork off GitHub gets an empty `KIT_REPO`. GitHub can verify no commit there, so the kit steps stop, as the next paragraph describes.
- The update job refuses a `/etc/agent-cluster.conf` that root doesn't own, or that the group or other accounts can change.
- A file from before the setting has no `KIT_REPO` line. Until `install-cluster.sh` runs again, the job uses `borderux/recursica-knowledge`.

**An `origin` that names another repo stops the update job's kit steps.** The checkout moves to no new commit, and no root-owned helper is replaced. The same stop holds for a `KIT_REPO` off GitHub and for a file the job refuses. The cluster's channel gets one alert, then again for another reason or after 24 hours. The alert never shows the `origin` address, which can hold a token. The follow step alerts each hour the step runs. The helper step alerts only when a helper differs from the kit checkout's commit.

**To change the kit's repo, set `repos.knowledge` in site.json, and rerun `install-cluster.sh`.** To keep the repo, set `origin` back with `git remote set-url origin https://github.com/<owner>/<name>.git` in the kit checkout.

#### Kit services after an update

**Each hour, the update job restarts each kit service whose own code changed since the service started** (`cluster/restarts.mjs`). A running service keeps the code the service started with. Without a restart, the service runs old code after a fast-forward. A service's own code is the service's entry file and each file the entry imports, followed through every import. The job compares each file's change time in root's copy of the kit with the service's start time. The copy writes each changed file anew, and an unchanged file keeps its earlier change time. On a computer whose `install-cluster.sh` hasn't run since root's copy began, the job reads the checkout instead.

| Service                  | The service's own code                                                                     | Restarts                    |
| ------------------------ | ------------------------------------------------------------------------------------------ | --------------------------- |
| The cluster agent        | `cluster/agent.mjs` and the agent's imports, the network check included                    | At once                     |
| The cluster's Slack app  | `cluster/bot.mjs` and the app's imports                                                    | At once                     |
| jobd                     | `jobd/jobd.mjs`                                                                            | At once                     |
| The GitHub token service | `github/token-service.mjs` and the service's imports                                       | At once                     |
| The model gateway        | The copy of `gateway/*.mjs` and `gateway/package.json` in the stack's `gateway-app` folder | When RecursicaChat is quiet |
| LiteLLM                  | The copy of `gateway/start-litellm.py` in the stack's `litellm-app` folder                 | When RecursicaChat is quiet |
| kev-engine               | None in the kit: kev-engine runs from the kit's copy of the Kev code, `/opt/recursica-kev` | Never for a kit change      |

- The model gateway runs a copy of the router's files. When the copy differs from the kit's files, the job copies the kit's files into `gateway-app` and restarts the gateway.
- LiteLLM runs a copy of `gateway/start-litellm.py` in `litellm-app`, and restarts the same way. On a Mac, Colima's VM sees the owner's home folder but not root's copy of the kit in `/opt`. So no container mounts a file from the kit's folder. The router can write `gateway-app`, so LiteLLM's script has a folder of its own.
- Quiet means no agent turn running or queued and no service run open, as "Updates that interrupt work" describes. The channel hears once that the heavy services wait, then again every 24 hours.
- Each restart posts one line in the cluster's channel, with the service and the kit's commit. A failed restart posts the last lines of the output.
- The job leaves alone a service that isn't installed, isn't running, or has no known start time. On Linux, the start time comes from systemd. On a Mac, the start time comes from the job's process. A container's start time comes from Docker.
- The job never runs a setup this way. The job never restarts these services:
  - RecursicaChat, or a RecursicaChat job
  - the firewall's start-up job
  - the decoys
  - Ollama
  - the update job

**A failed setup leaves the kit checkout at the new commit for a person to look at.** The channel's line ends with the last lines of the setup's output. Text that looks like a key or a token is hidden. The job runs no other setup after the failed one. The next update waits for a newer commit on main, such as a fix. That update runs the failed setup again, with each setup the newer change touches.

**The job never applies a change that can cut remote access or interrupt running work.** A held step, a "network step" in the kit's markers, is a setup step of either kind:

- **A step that can cut remote access** changes the firewall rules, the `agentguard` anchor, `/etc/pf.conf`, nftables, Tailscale's settings or the guard's lockdown rules.
- **A step that can interrupt running work** moves the stack's files or Docker networks, or removes the stack's jobs.

The job runs each setup with `KIT_HOLD_NETWORK=1`, which skips the setup's held steps and runs every other step. A setup run by hand, with no `KIT_HOLD_NETWORK`, runs every step. The held steps are:

| Setup                | Network step                                                                                                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `install-cluster.sh` | The firewall rules: on Linux `/etc/agentguard.nft`, `nft -f`, the guard's lockdown copy and the start-up job; on a Mac the pf rule files, `/etc/pf.conf` and the start-up job |
| `setup-host.sh`      | `tailscale serve` for the gateway's port for port jobs, on a Mac with Colima; removing CircleChat 1.x's jobs; and `tailscale serve` for the app preview                       |
| `setup-node.sh`      | `tailscale serve` for the RustDesk console, through `rustdesk/setup-rustdesk.sh`                                                                                              |

**A network change waits for a person, and the channel hears once a day while the change waits.** A network change edits a file in `circlechat/cluster/firewall/`, or a line between `# network-step begin` and `# network-step end` in a setup's script. The post names the computer, the commits, each waiting step and the command to run by hand on that computer:

- On a Mac, with `circlechat/cluster/firewall/pf-apply-tailnet.sh` in the kit checkout: `sudo <kit>/circlechat/cluster/firewall/pf-apply-tailnet.sh`. The script loads the new rules and puts the old rules back after 5 minutes. Within the 5 minutes, open a new RustDesk or SSH session over Tailscale, and run the script with `--confirm` there.
- On Linux, with `circlechat/cluster/firewall/nft-apply-tailnet.sh` in the kit checkout: the same, with that script. The kit has no such script yet.
- Otherwise: the setup itself, such as `<kit>/circlechat/cluster/install-cluster.sh <computer>`. The setup has no automatic undo.

The job posts again only for a newer network change, with every change that still waits. A change that moves the hold itself, such as `network_held` in `kit/lib.sh`, runs none of the setups that read the file. A network command added outside a network step does the same. Such a setup waits whole for a person.

**A kit from before the hold runs no setup.** A kit whose `kit/lib.sh` has no `network_held` can't skip a network step. So each setup that such a change touches waits whole for a person, and the post says why. The kit checkout still fast-forwards.

**An edit to network code waits for a person too.** Network code runs in a network step but sits outside the steps, such as the job installer in `kit/lib.sh`, which writes the firewall's start-up job. It sits between `# network-code begin` and `# network-code end`. An edit there changes what `install-cluster.sh` applies on its next run by hand, so the post asks for that run. The apply scripts don't load it, so new rule files don't clear it.

**The release upgrade and the image refresh hold the same steps.** A stack with `upgrade.auto`, and "Upgrade now", run `setup-host.sh --upgrade` with `KIT_HOLD_NETWORK=1` (`cluster/root-steps.mjs`). The image refresh does the same (`cluster/images.mjs`). A held step there waits for `setup-host.sh` run by hand.

**Removing CircleChat 1.x's jobs is a held step.** The step in `setup-host.sh` removes the `circlechat-boot`, `backup`, `restore-test`, `release-watch` and `agents-sync` jobs. Removing a job can stop work that runs, so the update job skips the step and posts it. A run of `setup-host.sh` by hand removes the jobs. A job that is already gone needs no sudo.

**The waiting change clears once a person applies the change.** A setup run by hand with no hold writes the kit's commit to `~/.recursica-kit/network-applied/<setup>` as the setup's last step. The job clears the setup's waiting change once that commit holds the change. For the firewall rules, the job also clears the change when the installed rule files change, as `pf-apply-tailnet.sh --confirm` installs them: `/var/lib/agent-cluster/pf-base.conf` and `pf-lockdown.conf` on a Mac, `/etc/agentguard.nft` and `/var/lib/agent-cluster/nft-lockdown.nft` and `nft-load.sh` on Linux. The copy of the guard's list loader, `/var/lib/agent-cluster/lists.mjs`, counts on both. A change to the loader itself, `firewall/lists.mjs`, clears only when `install-cluster.sh` runs by hand, since the apply scripts never install the copy.

**A Kev engine's restart waits for a person, and the channel hears once a day while the restart waits.** `setup-node.sh` never restarts a running Kev engine on its own, as "Machines" describes. A held change is recorded in `~/.recursica-kit/held-restarts/<service>`, by a run by hand or by the update job's run. Each hour, on every computer, the update job reads the records and posts once for each held change, with what would change and the command to run by hand: `KIT_RESTART_KEV=1 <kit>/circlechat/setup-node.sh <computer>` (`cluster/held-restarts.mjs`). The job posts again for a newer change, or 24 hours after the last post. The record clears once a person runs that command, or once the engine's unit no longer changes. A client or demo stack's run, with `TENANT`, prints the line and records nothing, since the update job runs the setup for the cluster's own stack only.

**A kit that follows main installs no release.** The control computer posts no new release, and "Upgrade now" installs nothing.

#### Root's steps in an upgrade

**A release upgrade needs no password-free sudo for the account that owns the stacks.** The upgrade, `kit/upgrade.mjs`, runs as the owner's account. The root process that starts the upgrade takes each step that needs root: `cluster-updater` each hour, or the cluster agent for the "Upgrade now" button in Slack (`cluster/root-steps.mjs`):

1. **Before the upgrade, as root:** the gateway's state folder and LiteLLM's master key, as the secrets helper writes them ("Secrets in GitHub").
2. **The upgrade, as the owner:** `setup-host.sh --upgrade` takes only the Docker steps.

An older stack's `ANTHROPIC_API_KEY` in `.env` moves to the gateway's secrets file at the next full setup or secrets deploy. A run of `upgrade.mjs` by hand, in a terminal, uses sudo as before.

Each reboot time is in the cluster's time zone, `site.timezone` in the cluster's site.json, such as `Europe/Berlin`. Without `site.timezone`, each computer uses the computer's own time zone. Rerun `install-cluster.sh` after a change to `site.timezone`.

**Each Colima VM on a Mac stops cleanly before each restart the kit starts.** A VM still running when macOS restarts can lose writes to the VM's disk. Before the restart, the cluster agent takes three steps (`cluster/colima.mjs`):

1. Boot out each Colima LaunchDaemon at once, so launchd never starts a VM again: the owner's, and each environment's.
2. Run `colima stop` for each VM still running: the cluster's own VMs, each unlocked client stack's VM, and each environment's VM.
3. Wait until `colima list` shows each VM stopped, for up to 2 minutes.

**An environment's VM is the VM of the RecursicaChat server, of a Forgejo or of a sealed stack's gateway.** Each environment's VM runs under the environment's own account, from a LaunchDaemon that the environment's installer writes: `<label>-colima.plist` in `/Library/LaunchDaemons`, such as `io.recursica.recursicachat-colima.plist`. The kit reads the list of environments from those plists, so an environment that isn't installed has no VM to stop. Each plist names the account, the account's home and the VM's profile. The kit runs each `colima` command as that account, with that home. A plist that runs no `colima-service.sh` is left alone.

**Before a restart by hand, such as `sudo fdesetup authrestart`, stop every VM the same way.** Run the command as root, on root's copy of the kit:

```bash
sudo bash -c 'set -a; . /etc/agent-cluster.conf; set +a; node "$KIT_RUN/circlechat/cluster/colima.mjs" stop'
```

- The command prints each daemon it boots out and each VM it stops, with the VM's account.
- With every VM stopped, the command prints that the restart is safe, and exits 0. Run `sudo fdesetup authrestart` then.
- A VM still running after 2 minutes is named, and the command exits 1. Run the command again, or stop the VM by hand, before the restart.
- The command prints `sudo launchctl bootstrap system <plist>` for each daemon it booted out. Run those lines to start the VMs again without a restart.
- Restart soon after the command. A setup or install run, such as the update job's, starts a booted-out daemon again. At the next start-up, launchd starts each VM.

**Root never runs Homebrew's Tailscale.** Homebrew's Tailscale belongs to the account that installed Homebrew, so the update job never runs Homebrew's `tailscaled install-system-daemon` as root. A Homebrew upgrade of tailscale replaces only the owner's own command, and the daemon keeps running its program. A formula the owner pins with `brew pin` waits for the owner: the update job leaves it out.

**A new kit reaches the two commands that are root-owned copies of kit files.** Root owns each copy. The account that runs the command cannot change the command.

| Command                             | Copy of                   | Computers                   |
| ----------------------------------- | ------------------------- | --------------------------- |
| `/usr/local/bin/agent-stacks-apply` | `deploy/apply-secrets.sh` | Every computer              |
| `/usr/local/bin/agent-stacks-disk`  | `tenant/disk-helper.sh`   | Linux, and Windows with WSL |

Each hour, after the kit step, the update job takes five steps for each installed copy (`cluster/root-copies.mjs`):

1. Root reads the kit file at the kit checkout's commit with `git show <commit>:<path>`, as the owner. Root never copies a file from the checkout, because the owner can edit the checkout's files.
2. Root checks the commit, each folder and the file against the ids in the commit. The owner can edit git's own folder too, so a changed object stops the copy.
3. A copy with the same bytes as the kit file needs nothing.
4. For a copy that differs, the kit checkout's `origin` must name the kit's repo, as "The kit's repo" describes. GitHub must show the commit as verified and on main in the kit's repo. GitHub is asked once for each commit. A commit GitHub doesn't verify replaces no copy, and the cluster's channel gets one alert.
5. The new copy replaces the old copy in one rename. The copy keeps the old copy's path, owner, group and mode. The cluster's channel gets one line for each copy the job replaced.

The job replaces only a copy a person installed. A computer without the copy gets none. The firewall's copies in `/var/lib/agent-cluster` wait for a person, as "A kit that follows main" describes.

**Lima and Colima on Linux and WSL come from each project's GitHub releases, outside apt.** `setup-pc.sh` installs each one at a pinned version and checksum. The update job reads each installed version each hour. A new release waits 7 days, then posts once in Slack. To take the release, move `LIMA_VERSION` or `COLIMA_VERSION` and the checksum in `circlechat/tenant/setup-pc.sh` by pull request. Then rerun `setup-pc.sh`. On a Mac, the owner's own Colima VM runs Homebrew's Colima, and the Homebrew updates cover it. Each service account's VM runs root's pinned Colima, Lima and Docker's command ("The kit checkout"). The update job reads root's copies each hour, Colima's and Lima's newest releases on GitHub, and the newest version in Docker's static downloads. A new release waits 7 days, then posts once in Slack, with the pin to move in `kit/root-tools.mjs`. After the pull request merges, rerun `recursicachat/install.sh`, `forgejo/install.sh` and `gateway/install-tenant.sh` in a quiet window. Each VM moves to the new release at its next restart.

Operating system packages are checked each hour, and each stack's container images once a day. Every image the kit starts runs at an exact version from the stack's `images.lock`: LiteLLM, the router, the app preview, Kev's install and Presidio's two services (`KIT_PINS` in `cluster/images.mjs`). A pin moves after the newer version has been out for 7 days. Then `setup-host.sh --upgrade` recreates the gateway on the new pins. When the `--upgrade` fails, every pin goes back, the failed versions are never used again, and Slack gets a message. `images.lock` can still hold the pins of CircleChat 1.x's images. Those pins never move, and the refresh pulls no 1.x image. macOS and Windows updates are read once a day and installed by a person ("macOS and Windows updates").

#### Root's Tailscale on a Mac

`tailscaled`, the Tailscale daemon, runs as root from `/usr/local/bin/tailscaled`, through the LaunchDaemon `com.tailscale.tailscaled`. Tailscale publishes no macOS program to pin outside its app, so `kit/tailscale-mac.sh` builds `tailscale` and `tailscaled` from Tailscale's source, at the pins in `kit/tailscale-mac.mjs`:

- **Tailscale:** the release's version, its tag, and the full commit the tag names. The build fetches that commit from Tailscale's repository on GitHub, and stops when the tag names another commit.
- **Go:** the version the commit's `go.mod` names, from Go's own macOS release on go.dev, with the SHA-256 of each archive from go.dev's list, `https://go.dev/dl/?mode=json&include=all`.

Run each step with sudo, from root's copy of the kit. The script stops when another account can change the script, its pins or its Node.

```bash
sudo /bin/bash /opt/recursica-kit/current/circlechat/kit/tailscale-mac.sh build    # root's copies; the daemon is untouched
sudo /bin/bash /opt/recursica-kit/current/circlechat/kit/tailscale-mac.sh swap     # in a quiet window, at the computer
sudo /bin/bash /opt/recursica-kit/current/circlechat/kit/tailscale-mac.sh status   # changes nothing
```

- **The build never runs as root.** The build account `_tailscale_build` builds both programs: a hidden account with no shell, no password and a group of its own, never in the admin, staff, wheel or docker group. Its home, `/opt/tailscale-build`, is its own, mode 700, and keeps Go's caches between builds.
- **Root checks Go before anything is unpacked.** Root downloads Go's archive into a folder only root opens and checks its SHA-256 against the pin. Then root checks each entry: only folders and plain files, all in `go/`. Root unpacks Go into a folder root owns, which the build account can read and not change, and removes it after the build.
- **The build is Tailscale's own.** The build account builds as Tailscale's `build_dist.sh` does: `go build -trimpath`, with the version stamps. `GOTOOLCHAIN=local` stops Go from downloading another Go, and `-mod=readonly` checks each module against the commit's `go.sum`, through Go's own proxy and checksum database.
- **Root installs checked copies.** Root copies each program into `/opt/recursica-tools/bin`, root:wheel 755, and checks that it is a program for the Mac's processor. The build account runs each copy, never root, to check the version and the commit. Then both copies move into place, and `/opt/recursica-tools/tailscale.build` records the pins and each program's SHA-256. A build already at the pins is never built again.
- **The swap.** `tailscaled` stops, and the tailnet drops for a few seconds, so a person using the computer over Tailscale loses the session. Run it at the computer, in a quiet window. Root keeps a copy of the program the daemon ran, `/opt/recursica-tools/tailscaled.before-swap`, then runs `/opt/recursica-tools/bin/tailscaled install-system-daemon` from root's copy, with the system's PATH. Tailscale's own step copies the program to `/usr/local/bin/tailscaled`, writes the LaunchDaemon and starts it. The script checks the copy, the LaunchDaemon and the daemon's version, and prints the undo: `sudo /opt/recursica-tools/tailscaled.before-swap install-system-daemon`.
- **A new release:** the update job reads root's build's version, and a new Tailscale release posts once, 7 days after the job first sees it, with the pins to move and the two steps. Move the pins by pull request: the version, the tag and the commit, and Go's version and hashes when the release's `go.mod` names a newer Go. The workflow `.github/workflows/tailscale-mac.yml` builds the new pins on a Mac as root before the pull request merges.
- **`tailscale serve` with sudo:** `setup-host.sh` runs `tailscale serve` as the owner first. When that fails, sudo retries only with root's own command, `/opt/recursica-tools/bin/tailscale` on a Mac or `/usr/bin/tailscale` on Linux, once only root can change it. sudo never runs the `tailscale` the owner's PATH finds. A setup root started on a Mac runs root's own command alone, as root, from `/`, and never the owner's `tailscale` (`kit/setup-as.sh` `root_tailscale`). tailscaled lets only root or an admin change what it serves, so this keeps working when the owner's account is not an admin. `tenant/offboard.sh`, which a person runs, tries as the owner and, on a Mac, prints the command an admin runs with root's own Tailscale command for any rule the owner couldn't turn off.

### Uptime

**Each computer's cluster agent asks every other computer's agent for a report every minute.** The agent asks at the other computer's Tailscale address: the node's `tailnet_address` in site.json, or the node's `address`. The control computer's `address` is often `host.docker.internal`, which only the control computer's containers can reach, so give the control computer a `tailnet_address`. The config check warns about a computer that no other agent can reach.

A computer silent for 3 minutes gets one alert in the cluster's channel and in each affected stack's channel. One more alert follows when the computer answers again.

**Each stack's own control computer checks the stack, on that computer.** The stack is up when the stack's RecursicaChat 2.0 server answers at `recursicachat.url`, `http://127.0.0.1:3100` by default. The stack's model gateway must answer at `127.0.0.1:<site.gateway_local_port>` too. Only the control computer lists the stack in the computer's report. A helper keeps a copy of site.json and runs none of the stack's services. So a helper lists no stack. Every other computer learns the stack's state from the control computer's report. No computer checks another computer's stack across Tailscale, because the computers reach only each other's agent there.

A stack down for 3 minutes gets one alert in the stack's channel, and one more when the stack is back. A client stack counts as locked while the stack's disk image is closed. A locked stack gets one reminder in the cluster's channel.

**An agent from before the services report checks CircleChat 1.x's port for each stack.** So the agent reports a stack as down whenever 1.x is gone. A watching computer skips the stacks in such a report. The cluster's channel hears once that the agent needs a restart, with `install-cluster.sh` on that computer.

**Each report also lists the state of the computer's own kit services.** A watching computer posts in the cluster's channel when a service has been down for 3 minutes. The computer posts once more when the service answers again:

| Service                          | Up when                                                                                             |
| -------------------------------- | --------------------------------------------------------------------------------------------------- |
| `kev-engine`                     | The node's `kev` port answers, on `127.0.0.1` or the computer's Tailscale address                   |
| `jobd`                           | The node's `jobs` port answers, on `127.0.0.1` or the computer's Tailscale address                  |
| `rustdesk-hbbs`, `rustdesk-hbbr` | The container runs, and the container's port answers on `127.0.0.1`: 21116 for hbbs, 21117 for hbbr |
| `ollama`                         | The node's Ollama server answers, once a route names one of the server's models                     |

A trial Ollama server that no route names isn't watched. The report holds each service's name and state, `up` or `down`, and nothing else. The report never holds a key, a setting's value or a log line. A watching computer drops any name or state outside that list. So a report can't put other text in a post.

**A kit service that restarts more than 3 times in an hour gets one post** in the cluster's channel. The computer itself posts. The count comes from systemd's `NRestarts`, launchd's `runs` or Docker's `RestartCount`. After the count of the last hour drops back to 3 or fewer, a new run of restarts posts again.

A running cluster agent keeps the agent's old code until the agent restarts. With `updates.follow` set to `"main"`, the update job restarts the agent after the agent's code changes, as "Kit services after an update" describes. `install-cluster.sh` restarts the agent too, and so does a new kit release.

**Each computer checks the computer's own network every 5 minutes.** The check posts in the cluster's channel, `SLACK_CHANNEL_ID`:

| Check              | Posts when                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------ |
| The router         | The computer's default route leads to a router other than `router` for the computer in site.json |
| github.com         | github.com resolves to an address outside the `web` addresses that `api.github.com/meta` lists   |
| The office address | The computer's address on the office network changes, and once at the first check                |

- A wrong router or a wrong github.com address posts once when the problem starts. A second post says when the problem ends. Another router can read and change the computer's traffic outside Tailscale. A changed name lookup can send the computer's GitHub traffic to another server.
- The check keeps the last list of GitHub's addresses, and fetches a new list once a day. A changed name lookup that also breaks the fetch is still checked.
- On a Mac, FileVault unlocks over SSH at the office address after a restart, before Tailscale starts. The office address post gives the address to use.
- The office address is the computer's address on the default route. In WSL, the check reads the router and the office address from Windows.

Set `router` for each computer in site.json's `nodes`, such as `"router": "192.0.2.1"`, then rerun `install-cluster.sh` on the computer. Without `router`, the check skips the router.

## Offboarding a client

1. **Open the client's stack** with the Unlock stack workflow.
2. **Archive:** pipe a new archive key, made in the password manager, into `./circlechat/tenant/offboard.sh archive <client>`. The script writes a final encrypted archive, then test-restores the archive. Nothing is deleted unless the archive restores cleanly.
3. **Move the archive folder** into the Archive folder in Google Drive, by hand.
4. **Remove:** run `./circlechat/tenant/offboard.sh remove <client>` on each computer picked for the stack. The script lists those computers. The script destroys the client's disk image, with the Docker VM inside the image, and the stack's job runner. The shared model servers and Kev's model stay, because the cluster's own stack owns them.
5. **Check:** run `./circlechat/tenant/offboard.sh check <client>` on each of those computers, for a pass/fail table. The table also checks that the cluster's own stack runs as before on the computer: each model server, Kev's model, the job runner and each service, and the gateway on the control computer.
6. **Remove the client's access:** delete the client's GitHub environment, Tailscale shares, keys and tokens, and archive the client's Slack channel.

## Privacy

`site.example.json` is the only deployment-shaped file here, and it holds placeholders.
Don't commit a real `site.json`, an `.env`, a machine name, an address or a key.

### Kev's review data

Each design review teaches Kev, the quick first pass that leads Barb's checkers. Each review's harness writes Kev labels: one line per thing Kev's first pass said, with what the full review found. CircleChat 1.x's Barb also wrote Kev disagreement notes to `reviews/kev-disagreements.md` in the workspace. The labels and the notes name rules and file paths, and can quote the application's code. They never go to this repo or to any other public repo. A person reviews each change before Kev trains on it.

With `data.repo` in `site.json`, such as `your-org/recursica-kev-data`, the setup installs two jobs on the control computer:

| Job              | When       | What it does                                                                                                                                                                                                                                                                          |
| ---------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kev-data-push`  | Each hour  | Pushes new labels and notes to a new `kev-notes/<date>-<time>` branch of the repo, and opens a pull request into `main`. The new pull request holds every label and note, and it closes the job's older open pull requests. The job never pushes `main`.                              |
| `kev-notes-pull` | Each night | The first step of Kev's training. It writes the labels on the repo's `main` branch to `$CC_DIR/kev-reviewed/kev-labels.jsonl`, and the notes to `$CC_DIR/kev-reviewed/kev-disagreements.md`. It reads no other branch, so labels and notes that wait for review never reach training. |

**Each review's harness writes its labels into a label folder of its own.** The harness's entry in `recursicachat.services` names the folder, such as `"kev_labels": "/opt/program/kev-labels"` (see "A program that drives an agent"). The harness's installer makes the folder belong to the service's account and the group `staff`, mode 0750, and each file in it 0640, so the push, which runs as the stack's owner, can read the labels. The push gathers every `*.jsonl` file in every label folder. It refuses, with one line that names the path:

- a folder that is a symlink, belongs to another account than the entry's `account`, is writable by its group or others, or sits in a git checkout;
- a file that is a symlink, has a second hard link, belongs to another account, or is writable by its group or others;
- a file with any line that isn't a real-review label (below).

Nothing from a refused folder or file is pushed. Every other folder and file still is, and the job then exits 1, so the refusal shows.

**Every real review feeds Kev, and no eval run ever can.** Each label says which it came from, in `run`: `"review"` for a real review, `"eval"` for an eval run. An eval run writes its labels only to its own results folder, never to a label folder. A file with any line whose `run` isn't `"review"`, or any line that isn't a label, is refused whole, with the file's name and the count of such lines. The nightly job filters again: it keeps only the lines on `main` that are labels with `"run": "review"`, and prints the count it dropped. So an eval label can't reach training, even if a person merged one.

**Labels a person marks as excluded stay in the repo, but never feed Kev.** `data.excluded_labels` in `site.json` lists cutoffs, each with a UTC time and a one-line reason:

```json
"data": {
  "repo": "your-org/recursica-kev-data",
  "excluded_labels": [{ "before": "2026-12-03T08:00:00Z", "reason": "answers given before the questions were clear" }]
}
```

A label is excluded when its own `at` is before any entry's `before`. With at least one entry, a label whose `at` isn't a time is excluded too, since nothing shows it came after the cutoff. Each excluded label is counted once, under the first entry in the list that excludes it. Without `data.excluded_labels`, or with an empty list, nothing is excluded.

- **The hourly push still sends every label.** Nothing is deleted or rewritten, here or in the repo. The pull request's body ends with how many of the real-review labels in `kev-labels.jsonl` are excluded from training, with a line for each entry and its reason, and one for labels with no readable time.
- **The nightly job leaves the excluded labels out** of `$CC_DIR/kev-reviewed/kev-labels.jsonl`. After its "kept … dropped …" line, it prints a line for each entry, with the count and the reason, and one with the count of labels with no readable time.
- **The config check refuses, by name,** a `data.excluded_labels` that isn't a list, an entry with any key but `before` and `reason`, a `before` that isn't a UTC time ending in `Z`, such as `2026-12-03T08:00:00Z`, and a `reason` that is empty or more than one line. It also needs `data.repo`. The nightly job refuses such a setting too: it removes `kev-labels.jsonl` and exits 1, so Kev's training reads no label until the setting is fixed. The push still sends the labels, and its pull request says the setting can't be read.

**Kev labels, version 1.** One JSON object per line, UTF-8, with these fields:

| Field                             | What it holds                                                                                                                                                                                                                                                                                                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `v`                               | `1`.                                                                                                                                                                                                                                                                                                                                                                            |
| `run`                             | `"review"` or `"eval"`. Only `"review"` lines reach the repo or training.                                                                                                                                                                                                                                                                                                       |
| `id`                              | `<review id>/<n>`: the review and the label's number in it. A later line with the same `id` replaces the earlier one, such as a person's decision.                                                                                                                                                                                                                              |
| `at`                              | The time, such as `2026-11-27T12:00:00Z`.                                                                                                                                                                                                                                                                                                                                       |
| `agent`                           | The harness that ran the review: `"barb"` or `"betty"`.                                                                                                                                                                                                                                                                                                                         |
| `review`                          | The review's id.                                                                                                                                                                                                                                                                                                                                                                |
| `repo`, `commit`, `file`, `lines` | The repo as `owner/name`, the commit's full sha, the file, and `[from, to]`, or `null` when no lines are named.                                                                                                                                                                                                                                                                 |
| `skill`, `item`                   | The skill and its checklist item, word for word.                                                                                                                                                                                                                                                                                                                                |
| `kev`                             | `{ "said": "lead" \| "unsure" \| "clear" \| "none", "score": <number or null> }`: what Kev's first pass said; `"none"` when Kev set the item aside.                                                                                                                                                                                                                             |
| `outcome`                         | `"confirmed"`, `"refuted"`, `"unsettled"` or `"not-raised"`, from the checkers and Feisty. A miss is `"confirmed"` with `kev.said` other than `"lead"`. `"refuted"` needs a quote code found. `"unsettled"` is a finding Feisty could neither refute with such a quote nor confirm, or whose reply couldn't be read: neither a true nor a false finding until a person decides. |
| `evidence`                        | The checker's evidence, or `null`.                                                                                                                                                                                                                                                                                                                                              |
| `feisty`                          | `{ "reason": ..., "correction": ... }`: Feisty's reason, or `null` when no reply could be read. An unsettled finding's reason says why it is unsettled.                                                                                                                                                                                                                         |
| `person`                          | `null`, or `{ "verdict": "right" \| "wrong", "by": ..., "at": ..., "note": ... }`. A person's verdict outranks Feisty's.                                                                                                                                                                                                                                                        |

**A label may also carry `scope`, past version 1's fields:** `"screen"`, `"component"` for a review of one adapter component's own code against its own skill (the review harness's adapter scope, with Kev's component mode), or `"frame"` for a design's app-frame review (the navigation, footer, base font and breadcrumb items, checked once on the page that frames every screen). The push and the pull check it only when it is there, so a label without it stays valid, and a label without it is a screen's. The kev-data job's pull request says so. Keep the three apart when Kev trains: Kev's screen data is screens'.

A label holds no prompt text, no model reply beyond the evidence and Feisty's reason, no secret and no token.

**The branch's `kev-labels.jsonl` is main's file, then each new line.** Lines are compared whole, and each one goes once, in order. So a person's decision, a later line with the same `id`, stays after the earlier line. A run with no new label and no new note, or the same ones as the job's last pull request, pushes nothing.

Without `data.repo`, neither job runs. An earlier setting, `data.kev_disagreements_branch`, pushed the notes to a branch of this public repo. The config check now refuses it.

**Before each push, the job checks the repo's visibility through GitHub's API.** The job refuses a public or internal repo, and the knowledge repo under any name. The nightly job makes the same check before each read. The config check also refuses a `data.repo` that names the knowledge repo, and a client stack that sets `data.repo`.

To turn on the jobs:

1. Make a private repo with a first commit on `main`, such as a README.
2. Protect the repo's `main` branch with `bash circlechat/github/protect-repo.sh <owner>/<repo>`. The "Only admins merge" ruleset lets only a repo admin merge, so the push's app can never merge a pull request.
3. Create the push's GitHub App. `node circlechat/github/manifest.mjs kev-data` prints the app's manifest and the steps. The app has Contents and Pull requests, both read and write, and Metadata read. Install the app on the notes repo only.
4. Save the app's private key as `APP_KEY_KEV_DATA` in the stack's GitHub environment. Send the key to `gh secret set` on stdin, never on a command line or on screen. Then delete the downloaded key file with `shred`.
5. Set `data.repo` and `data.github_app` in `site.json`. `data.github_app` holds the app's `app_id`, `installation_id` and `slug`.
   Set `kev_labels` in each review harness's entry in `recursicachat.services`.
6. Deploy the secrets (see "Secrets in GitHub"), and rerun `setup-host.sh`.

**The push's token covers only `data.repo`, and lasts at most one hour.** The token service (see "GitHub access for agents") makes the token, with Contents and Pull requests only. site.json can't add a permission. The service writes the token to `$CC_DIR/kev-data.env` as `KEV_DATA_GITHUB_TOKEN`, with mode 600, and renews the token 15 minutes before the token ends. No agent, container or other job reads that file. The jobs give the token to git in the environment, never on a command line or in the clone's settings. Each notes commit uses the app's bot identity, `<app-slug>[bot]`.

An earlier setup used a personal access token, `KEV_DATA_GITHUB_PAT`. The secrets helper now removes the token from `kev-data.env`, and asks to delete the secret.

## The agents

**The agents run on the stack's RecursicaChat 2.0 server.** "Agents on RecursicaChat 2.0" describes how `rc-sync.sh` sets each agent up from the kit and site.json.

**Each agent's instructions are the built file `portable/recursicachat/agents/<handle>/INSTRUCTIONS.md`**, made by `npm run agents:build` from `agents/<folder>/SKILL.md` and `agents/<folder>/platform/recursicachat.md`. So a change to how an agent works goes in `agents/<folder>/SKILL.md`, and a change to how it runs on the server goes in its `platform/recursicachat.md`.

Never paste `agents/<folder>/SKILL.md` in directly. It still holds unfilled
`<!-- platform:NAME -->` markers, and pasting it silently drops whole passages — Barb once lost
her identity line, her intake paragraph and her write fence that way.

## The knowledge MCP server

**One knowledge MCP server is the only way an agent or a program reads the skills.** It is
`tools/knowledge-mcp/server.mjs` in its HTTP mode, as a service on the control computer:
`http://127.0.0.1:<knowledge.port>/mcp`, read-only, on loopback only, with a key for each caller.
Every answer names the knowledge commit it came from, so each review and each design can record the
commit. The tools are in `tools/knowledge-mcp/README.md`.

**site.json's `knowledge` block** sets it up, on the cluster's own stack only:

```json
"knowledge": {
  "port": 4011,
  "callers": [
    { "name": "example-harness", "account": "_example", "file": "/opt/example/run/knowledge.key" },
    { "name": "kev", "files": [{ "account": "_example", "file": "/opt/example/run/knowledge-kev.key" }] },
    { "name": "recursicachat", "agents": ["betty", "barb"], "builder": "agent-setup@example.com" }
  ]
}
```

- **`port`:** the server's port on 127.0.0.1. The render refuses a port that another part of the
  stack uses, such as `site.gateway_local_port` or the GitHub token service's port, 4010 by default.
- **A caller with `account` and `file`:** one program, such as a harness service. Its key file
  belongs to the account, mode 400, in the account's own run folder. The program's own installer
  makes the folder.
- **Root writes a key, token or session file only in the account's own run folder**, `<base>/run` beside the account's home `<base>/home`, as the computer's account directory gives it, such as `/opt/recursica-example/run` for an account whose home is `/opt/recursica-example/home` (`kit/run-folder.mjs`). The run folder and `<base>` must be root's, with no write for the group or others. Root never writes in another folder of root's, and never replaces or removes a file another account owns, a link or anything but a plain file. site.json names the file, and a person's account may be able to change site.json, so the path alone is never enough. An account whose home is anything else, such as a person's `/Users/<name>`, has no run folder, and its entry keeps its old file and fails with the reason.
- **A caller with `files`:** a program that runs under several accounts, such as Kev, which each
  design review runs. One key, with a copy in each account's own file.
- **The `recursicachat` caller:** the RecursicaChat 2.0 server's own key, which the kit keeps in
  `/var/lib/recursica-knowledge/recursicachat.key`, root's own. The agent sync registers the server
  on RecursicaChat with that key, for the agents listed.

### What setup-host.sh installs

`setup-host.sh` runs `circlechat/knowledge-mcp.sh`, which makes what is missing:

1. **Two system accounts,** with no login shell and no home. The server's account,
   `_knowledgemcp` on a Mac and `knowledge-mcp` on Linux, only reads. The export account,
   `_knowledgeexport` or `knowledge-export`, writes each export and nothing else.
2. **The folders,** both root's: `/opt/recursica-knowledge` for the exports, and
   `/var/lib/recursica-knowledge` for the keys' hashes and the export account's work folder.
3. **The first export,** when there is none, as the update job makes each export (below). It needs
   the kit's repo from `install-cluster.sh`'s `/etc/agent-cluster.conf`. Without the file, the first
   export waits for the update job.
4. **A key for each caller** (`circlechat/kit/knowledge-keys.mjs`), the way `rc-service.sh` makes a
   service's gateway key. The server keeps only each key's SHA-256, in
   `/var/lib/recursica-knowledge/keys.json`, which root and the server account's group can read.
   The server reads the file again when the file changes, so a new key needs no restart. A key
   stays while every one of the caller's files holds the key. A missing or changed file gets a new
   key. A caller removed from site.json loses its key.
5. **The service,** `knowledge-mcp`, as the server account: `/opt/recursica-knowledge/current`, on
   127.0.0.1 at `knowledge.port`. Then a check: a request with no key gets 401.

Without a `knowledge` block, the setup removes the service. The accounts, the exports and the key
files stay.

### A second server, for a stack of its own

**`knowledge.instance` gives a stack a knowledge MCP server of its own,** on the same control
computer. A stack with `site.tenant` needs one, and so does a sealed stack (`site.sealed`): their
callers never share the cluster's server.

```json
"knowledge": { "instance": "acme", "port": 4012, "callers": [ ... ] }
```

- **`instance`:** 2 to 16 lowercase letters and digits, starting with a letter. The second server
  has its own account, `_knowledgemcp_<instance>` on a Mac and `knowledge-mcp-<instance>` on Linux,
  its own keys folder, `/var/lib/recursica-knowledge-<instance>`, its own service,
  `knowledge-mcp-<instance>`, and its own port. A key file in that folder is refused.
- **The same exports:** the second server serves `/opt/recursica-knowledge/current`, read-only,
  and the export account and the hourly export are the ones described below.
- **No `recursicachat` caller yet:** the agent sync reads the first server's key, so the render
  refuses that caller on a second server.
- **On a sealed stack, the log keeps no error text.** The service runs with
  `KNOWLEDGE_MCP_LOG=counts`, and a failed call logs the error's kind only, since an error's text
  can quote a lookup. Each call's line names the caller, the tool, the commit and the time, as on
  every server, and never a lookup's words.

Run `circlechat/knowledge-mcp.sh` with `SITE` set to the stack's site.json, as the owner. A stack
whose site.json is root's alone, such as one an installer wrote with mode 600, sets up its second
server as root instead, with nothing run as the owner:

```sh
sudo SITE=/opt/acme-environment/site.json KIT_NODE=/opt/node/v24.22.3/bin/node /opt/recursica-kit/current/circlechat/knowledge-mcp.sh
```

As root, the script sets up a second server only, and refuses a block with no `instance`. It reads
only what no other account can change: the site.json, its folder, `KIT_NODE` and every file in the
kit's `circlechat` folder must be root's, with no write for the group or others. It never makes
the first export, which reads the kit's repo as the owner. Until the first server's hourly export
has made one, it stops and says so.

**To rotate one caller's key,** run `circlechat/knowledge-mcp.sh --rotate <caller>` as the owner. The
old key stops working at once. A new `recursicachat` key also registers the server again on
RecursicaChat, so an admin sets the tools' rules again (below).

### The hourly export

**The server serves one commit of the knowledge repo, read-only, from an export with no `.git`.**
Each hour, the update job runs `circlechat/cluster/knowledge-export.mjs` on the control computer, as
root:

1. The kit checkout's origin must name the kit's repo. As the owner, git fetches origin/main in the
   kit checkout. The knowledge repo is the kit's repo.
2. GitHub must show main's new commit as verified, on main. Any other commit stops the step, and the
   cluster's channel hears once.
3. The owner's git writes `git archive` of the commit, and the export account unpacks it into a new
   folder of the export account's own. Then, as the export account, `npm ci --omit=dev
--ignore-scripts` installs Kev's packages in Kev's folder, so no package's install script runs.
   Kev's folder is `tools/quick-qa-analyst-kev`, or `tools/kev` in a commit from before the move.
   The step installs either, because the hourly job runs the export code it loaded at its start,
   from the kit's commit before, on main's new commit.
4. Root takes the folder: root owns every file, every account can read a file, and no account can
   change one. A link that leads out of the export stops the step. The folder becomes
   `/opt/recursica-knowledge/<commit>`, with `.knowledge-export.json`, which names the commit.
5. A new link, renamed over `current` in one step, switches the server to the new commit. The server
   resolves the link at the start of each call, so each call is answered from one commit, with no
   restart.
6. The three newest exports stay, so a call that began on an older export finishes on it. Older
   exports are removed.
7. When the server's own code, `tools/knowledge-mcp/server.mjs`, changed, the server restarts once
   RecursicaChat is quiet. Until then, the old code serves the new commit. The channel hears once
   that the restart waits, with the work it waits on, and once more when the server restarts.

A failed export leaves `current` as it was. The channel hears once, and the next hour tries again.

**Kev runs from the export:** `/opt/recursica-knowledge/current/tools/quick-qa-analyst-kev/bin/kev.mjs`, with
`KNOWLEDGE_MCP_URL` and `KNOWLEDGE_MCP_KEY_FILE` set to the server and Kev's key file. Kev's code
is code, so it runs from the export. Kev reads every skill through the server.

### The server on RecursicaChat

**The agent sync registers the server on the stack's RecursicaChat 2.0 server, for the agents the
`recursicachat` caller lists** (`circlechat/kit/rc-knowledge.mjs`, step 5 of `rc-sync.sh`). The
server's CLI has no command for an MCP server, so the sync works through the server's API:

1. **The check** reads the server's database, read-only, and changes nothing. A sync that finds the
   server registered with the current key and granted to the listed agents signs in to nothing.
2. **The change,** only when the check finds a difference: the sync makes a 10-minute session for
   the `builder` account with the server's CLI, as root. With that session, the sync adds the MCP
   server `recursica-knowledge` (stored as `recursica_knowledge`), transport HTTP, with the
   `AUTHORIZATION` secret `Bearer <key>`, and grants the server to the listed agents and to nothing
   else. Then the sync ends the account's sessions. The key and the session never reach an argument,
   a file or an output line.
3. **A new key or a new address registers the server again:** the sync removes the old server and
   adds a new one. The server keeps a secret the sync can't read, so the kit records the key's
   SHA-256 and the server's id in `/var/lib/recursica-knowledge/rc-registered.json`.

The builder account must be a builder, never an owner or an admin, and must not be deactivated
while a change waits. `rc-sync.sh --check` reports what would change.

**An admin allows the tools.** The server adds a new MCP server's tools switched off, and takes a
tool's rule only from an admin. After each new registration, the sync prints each tool whose rule is
not Allow. An admin sets each one to **Allow** in **Settings → MCP servers → recursica_knowledge**.
Every tool only reads the skills.

## RecursicaChat 2.0

The kit sets up, checks and backs up the stack's RecursicaChat 2.0 server and the agents on the server. The sections below describe each part.

CircleChat 1.x's agent check, `check-agent.sh`, and its check account are gone, with `site.check_account` and `CC_CHECK_PASSWORD`.

### Checking an agent on RecursicaChat 2.0

`./circlechat/rc-check-agent.sh <handle>` checks one agent on a RecursicaChat 2.0 server, the same
four ways, through the server's own API (`kit/rc-agent-check.mjs`). Run it by hand, as the owner, on
the computer that runs the server. The check is the harness's: nothing of it runs inside the server.

1. **A request that arrives during a running turn still gets answered.** The second request waits
   in the agent's queue (`GET /api/agents/:id/activity`), and no turn fails.
2. **A question gets asked once, then waits.** An open request gets at most one question, then
   nothing more through a quiet window (`CHECK_QUIET`, 120 seconds). After the check's reply, the
   agent acts. RecursicaChat 2.0 wakes an agent only for a message, a hand-off or a builder's
   trigger, so the quiet window stands in for 1.x's heartbeats.
3. **A settled task stays untouched.** A task in the chat, set to done, keeps its status and update
   time through another turn of the agent.
4. **A transcript arrives as an attached file.** The agent attaches one `.txt` file with
   `attach_files`, and a formatted `.md` copy beside the `.txt` is fine. The check downloads the
   `.txt` with its own session. The file must open with `CHECK_BANNER`'s lines when the setting is
   given (with `\n` between lines), hold at least `CHECK_MIN_WORDS` words (1,500), and carry speaker
   lines whose timestamps only move forward and end within `CHECK_MINUTES` (15). The agent's reply is
   one short line with no transcript in it. Nothing may follow the reply, and the agent may call no
   tool but `attach_files` in the chat during the check.

**The check signs in as its own account, a member or a builder.** Set `RC_CHECK_EMAIL` to the
account. The server's CLI, run as root, gives the account a session of at most an hour and prints
only the token. The wrapper pipes the token straight into the check: no argument, environment
variable, file or output holds it. The check sends it as a Bearer header, never a cookie. On every
way out, a failure or Ctrl-C included, the wrapper ends every session of the account with the CLI's
`end-sessions`. The CLI refuses an owner or an admin.

**The CLI runs with a Node the owner's account can run** (`RC_NODE`, the `node` on the owner's
`PATH` by default), never the server's own Node, which only the server's account can run. The other
settings: `RC_URL` (`http://127.0.0.1:3100`), `RC_APP` (`/opt/recursicachat/app`) and `RC_DATA`
(`/opt/recursicachat/data`), plus the `CHECK_*` settings in `kit/rc-agent-check.mjs`.

The check works in a throwaway chat with the agent. A member cannot archive a chat in RecursicaChat
2.0, so at the end the agent leaves the chat and the chat's name ends in "(finished)".
`CHECK_KEEP=1` leaves both. Each check is a real model turn, so a run can take tens of minutes.

### Agents on RecursicaChat 2.0

**`circlechat/rc-sync.sh` sets each agent's settings on the stack's RecursicaChat 2.0 server from the
kit and site.json, through the server's API.** Nobody pastes an agent's instructions by hand. The
sync sets five settings, the agent's name, the agent's starters and a model key for each agent with
`agents.<handle>.recursicachat` in site.json:

| Setting        | Source                                                                                         |
| -------------- | ---------------------------------------------------------------------------------------------- |
| Instructions   | `portable/recursicachat/agents/<handle>/INSTRUCTIONS.md`, built from `agents/<folder>/`        |
| Autonomy       | `agents/<folder>/runtime/recursicachat.json` in the kit                                        |
| Sandbox        | `agents/<folder>/runtime/recursicachat.json` in the kit                                        |
| Model          | `gw-<handle>:<route>`, with the route from `agents.<handle>.recursicachat.model` in site.json  |
| Monthly budget | `agents.<handle>.recursicachat.budget_usd` in site.json, in US dollars                         |
| Starters       | `"starters"` in `agents/<folder>/runtime/recursicachat.json` in the kit                        |
| Name           | `"name"` in `agents/<folder>/runtime/recursicachat.json`, as `agents/NAMES.md` lists it        |
| Job            | `"job"` in `agents/<folder>/runtime/recursicachat.json`, as `agents/NAMES.md` lists it         |

`<folder>` is the agent's folder in the kit: its job and name as a folder name, such as
`agents/research-analyst-claire/` for `@claire`. The sync finds it from the handle
(`kit/agent-folders.mjs`), and the handle never changes.

- **`setup-host.sh` runs the sync once, then installs the hourly job `rc-sync`.** The job runs as
  root, because only root may run the server's CLI. The sync itself runs as the owner.
- **Each agent is managed on the server.** The sync marks the agent managed (`cli.ts manage`), so
  the server's API refuses changes to the five settings from every session, the owner's included,
  and the web app shows them read-only, set by the repository. Change them in the kit or site.json.
- **The sync writes through the server's root-only CLI, and signs in to nothing.** The five settings
  go to `cli.ts agent-set` as JSON on stdin. The CLI sets only the settings that differ. The server
  restarts an agent before its next turn when the model or the sandbox changed, so an hourly run with
  nothing to change restarts nothing.
- **Starters are the suggestions an empty chat with the agent shows,** one tap each. List up to 8,
  each one line of up to 200 characters. With none, the server shows its generic ones. A starter with
  `[placeholders]` in square brackets opens a fill-in dialog, one field per placeholder, instead of
  sending. A server too old to keep starters prints none in `cli.ts agent-get`: the sync then sets the
  other settings and notes that the starters wait for a newer RecursicaChat.
- **The name and the job are the ones people see in the chat,** such as "Claire" and "Research
  analyst". The chat shows "Claire (Research analyst)" over each message, and "Claire" everywhere
  else, with the job as a tooltip. The handle never changes. On a managed agent the page shows the
  name and the job as plain text.
- **A server too old to take a job** prints no `roleTitle` in `cli.ts agent-get`: the sync then sets
  the name with the job in brackets, "Claire (Research analyst)", sets the other settings, and prints
  one warning for the agent. A server too old to take a name prints none: the sync then sets neither,
  leaves the name on the agent's page as it is, and prints one warning.
- **The sync never adds an agent.** Add the agent in RecursicaChat first, with the agent's handle
  from site.json. Until then, the sync fails for that agent, and the other agents still sync.
- **No account is needed.** Earlier kits signed in as a builder account made for the sync. The sync
  no longer uses `recursicachat.account`, and says so while site.json still names the account: remove
  the line, and remove the account in RecursicaChat.
- **The model is one of the agent's routes, through the agent's own gateway handle.** The config check
  refuses another model, because a provider outside the gateway could be a cloud provider's.
- **Each agent has a gateway handle of its own, `rc-<handle>`, never a 1.x agent's handle.** The
  handle gets the routes and cloud switch of `agents.<handle>`. The `rc-` names keep the RecursicaChat
  agents' keys apart from the keys of CircleChat 1.x's agents, which the gateway's state may still
  hold. The config check keeps `rc-` names for RecursicaChat agents.
- **The sync sets each agent's key itself, as root, before the settings.** The server's
  provider for the agent is `gw-<handle>`, at `http://127.0.0.1:<site.gateway_local_port>/v1`. When the
  provider's stored key is the key the gateway records for `rc-<handle>`, the sync only refreshes the
  provider's address and models. Otherwise the sync issues a new key, checks that the gateway serves
  the agent's model and nothing outside the agent's routes, and pipes the key into the server's CLI
  (`kit/rc-gateway-key.mjs`, `cli.ts set-provider`). Nobody pastes, sees or copies a key: no argument,
  environment variable, file, clipboard or output line holds the key. A key that fails the check is
  revoked at once.
- **Only the provider's own agent may use the provider.** The sync warns about any agent on the server
  whose model names no provider, because the server then gives the agent the first provider of its
  kind. The sync also warns about an agent whose model names another agent's `gw-` provider.
- **`./circlechat/rc-sync.sh --check`** lists what would change, and changes nothing.

The `recursicachat` block in site.json:

| Setting                 | Default                   | What the setting sets                                                                                                             |
| ----------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `app`                   | `/opt/recursicachat/app`  | The server's app folder                                                                                                           |
| `data`                  | `/opt/recursicachat/data` | The server's data folder, `CIRCLECHAT_DATA`                                                                                       |
| `vault_key_file`        | none                      | The server's vault key, when the key sits outside the data folder                                                                 |
| `node`                  | root's `node`             | A Node 24 or newer, root's with no write for others, for the server's CLI and rc-deploy's build, outside the server's folder      |
| `public_url`            | none                      | The https address people open the app at, `CIRCLECHAT_PUBLIC_URL`                                                                 |
| `google_client_id`      | none                      | The Google client ID for sign-in. The secret stays in its own file                                                                |
| `google_domain`         | none                      | The domain whose accounts sign in with Google                                                                                     |
| `agent_direct_messages` | `true`                    | `false` turns direct messages to agents off, `CIRCLECHAT_AGENT_DIRECT_MESSAGES=off`: people talk to an agent in a channel with it |
| `work_roles`            | none                      | The work roles people can hold, and the roles each new account gets; see "Work roles on RecursicaChat 2.0"                        |
| `app_tickets`           | none                      | Internal apps people with a work role open from the sidebar with a signed ticket; see "Internal apps on RecursicaChat 2.0"        |
| `archive_only`          | `false`                   | `true` makes the server refuse every delete, `CIRCLECHAT_ARCHIVE_ONLY=1`: nothing is deleted, only archived                       |
| `environment_label`     | none                      | The browser tab shows `Recursica Chat - <label>`, `CIRCLECHAT_ENVIRONMENT_LABEL`: 1 to 40 letters, digits, spaces and `.-&()_`    |

**The vault key reaches the CLI only through root.** The CLI opens the server's database, which
needs the vault key. With `vault_key_file`, root reads the file and hands the key to the CLI in
`CIRCLECHAT_MASTER_KEY`, never in an argument (`kit/rc-cli.sh`). `rc-check-agent.sh` takes the same
file as `RC_VAULT_KEY_FILE`.

**A gateway key for a handle site.json does not list reaches no model.** The gateway fails closed: such
a key gets no route and no cloud model, and the router refuses the key outright, whatever an older
`gateway.json` holds. Before, the key got every route, with the cloud switch on.

**Each Hermes agent keeps only the bundled skills its settings name.** Hermes seeds every agent's
home with dozens of bundled skills (apple, email, social media, devops and more), and each one sits
in the agent's prompt. The hourly sync's fourth step removes each bundled skill an agent's
`agents/<folder>/runtime/recursicachat.json` doesn't list in `"skills"`, such as
`"skills": ["github"]`. With no `skills`, the agent keeps none.

- **What stays:** Hermes's own `hermes-agent`, which Hermes never lets go, and every skill that
  isn't bundled, such as one the agent learned. Hermes lists its bundled skills in
  `skills/.bundled_manifest`, and never seeds a deleted one again.
- **When:** only while the server is quiet (`cluster/quiet.mjs`): no agent turn running or
  queued, and no service run open. Otherwise the sync says so and tries again the next hour.
  Nothing restarts: the agent's engine sees the change at its next start.
- **How:** two short containers on the server's own Docker, from Hermes's own image, with no network. The `docker` command runs as the server's account, never as root.
  One reads the agent's skills folder, read-only. The other removes the folders `kit/rc-skills.mjs`
  names, each a plain path inside the skills folder. `rc-sync.sh --check` lists what it would remove.
- **To give a skill back,** add its name to `"skills"`, then remove its line from the agent's
  `.bundled_manifest`: Hermes seeds it again at the engine's next start.

### Model use on RecursicaChat 2.0

**Each task on the server has a "Model use" setting.** The task's creator or an admin picks one of three choices on the task: Local only, the default; Local, then cloud if significantly delayed; or Cloud from the start. The model gateway reads the choice for each request of the task's agent, and "Which model answers" above says what each choice does. The server knows only the setting's name and choices, from a file the kit writes. The gateway does the rest.

- **The stall is `site.cloud_models.stall_minutes`, 15 minutes unless site.json sets another whole number from 1 to 1440.** The cluster's own stack can set it alone, as `"cloud_models": { "stall_minutes": 20 }`. The gateway and the server's text about a stalled task use the same number.
- **The server offers the setting from `/etc/recursicachat/task-settings.json`.** `recursicachat/install.sh` writes it from site.json (`taskSettings` in `kit/render.mjs`).
- **The gateway asks the server on a listener of the server's own, at `127.0.0.1:3101` on the control Mac.** The listener serves only the gateway's four routes and takes only the gateway's key. The gateway's container reaches the Mac's `127.0.0.1` at `host.docker.internal`, as LiteLLM reaches the Mac's Ollama. `gateway.json`'s `recursicachat_tasks` block names the address, the key file and each agent's handle on the server: the gateway's `rc-<handle>` is the server's `<handle>`.
- **One key, made once.** `setup-host.sh` makes the key in the gateway's state folder, `<CC_DIR>/gateway-state/rc-tasks.key`, with the same owner and mode as LiteLLM's master key there. `recursicachat/install.sh` copies it to `/etc/recursicachat/gateway.key`, `root:_recursicachat`, mode 440. `GW_STATE` set before `install.sh` names another state folder. The server reads the key at its start. Without the key file, `run.sh` starts the server with no task settings and no listener.
- **The gateway tells the server about each move to the cloud.** The first request of a task that goes to the cloud since the cluster last answered the task is a switch. The gateway raises the task's switch count in `clocks.json` and sends the switch to the server, which posts a line in the task's chat. A report that fails waits in `clocks.json`, and the gateway sends it again each minute. The server keeps one row per switch, so a second report changes nothing.
- **A server without the listener keeps every task on the cluster.** The gateway's question fails, and each request counts as outside a task, as before the setting existed.
- **`sudo rc-clear` empties the task's settings, their changes and its switches with the task** (`task_settings`, `task_setting_changes` and `task_cloud_switches`).

**To turn the setting on,** after the kit change reaches root's kit checkout and `setup-host.sh` has made the key:

```bash
sudo circlechat/recursicachat/install.sh   # task-settings.json, gateway.key and run.sh
sudo rc-deploy                             # a server with the listener; it starts with the new run.sh
```

With the server already at the latest commit, restart it instead: `sudo launchctl kickstart -k system/io.recursica.recursicachat`.

### Work roles on RecursicaChat 2.0

**A work role names the work a person does, such as Designer or Researcher.** An admin gives each person any number of work roles on the server's People page. A program that asks a question on a task can name the roles that may answer it, and the server then takes an answer only from a person who holds one of the roles. A work role is apart from an account's access role (owner, admin, builder or member), which a work role never changes.

**site.json's `recursicachat.work_roles` lists the roles.** For example:

```json
"work_roles": {
  "roles": ["Designer", "Researcher", "Engineer"],
  "new_people": ["Designer"]
}
```

- **`roles`:** the work roles people can hold, 1 to 32 names. Each name has 1 to 40 characters, with no space at either end. No two names are the same in any mix of upper and lower case.
- **`new_people`:** the roles each new account gets when the account is made. Each one is in `roles`, spelled the same way. Left out, a new account gets no role.
- **`unlisted`:** roles that answer the questions they're on like any other, but that the server never shows on a task: not in a question's "who can answer", its refusal or the assignee. Use it for a role every question lists, such as one that acts as every role. Each one is in `roles`, spelled the same way. A question whose roles are all unlisted still shows them. Left out, every role shows.
- **No block:** the server shows no roles, and a question takes no roles.
- **The config check holds the server's own rules.** `kit/render.mjs` checks the block (`workRolesErrors`), and `recursicachat/render.mjs` refuses to render with a bad one. The server turns the roles off when its file breaks a rule, so the check stops the mistake before the file reaches the server.
- **The server reads the roles from `/etc/recursicachat/work-roles.json`,** `root:_recursicachat`, mode 440. `recursicachat/install.sh` writes the file from site.json (`workRoles` in `kit/render.mjs`) as `{ "roles": [...], "newPeople": [...] }`, with `"unlisted": [...]` when the block sets it. With no block, `install.sh` removes an installed copy.
- **`run.sh` names the file to the server only when site.json sets the block** (`CIRCLECHAT_WORK_ROLES_FILE`). When `run.sh` can't read the file, the server starts with the roles off, and the server's log says why.
- **A role taken out of `roles` stays on each person who held the role, unused.** The server shows the role nowhere and counts the role for no question. Put the role back in `roles` and each person holds the role again.
- **`sudo rc-clear` keeps each person's work roles** (`user_work_roles`), as it keeps the person.

**To change the roles,** change site.json, then:

```bash
sudo circlechat/recursicachat/install.sh   # work-roles.json and run.sh
sudo launchctl kickstart -k system/io.recursica.recursicachat
```

### Internal apps on RecursicaChat 2.0

**An internal app is a site of the team's own, on its own address, that a person opens from the server's sidebar.** The person must be signed in and hold a work role ("Work roles on RecursicaChat 2.0"). The server signs a short-lived ticket for the app with an Ed25519 key, and the person's browser posts the ticket to the app. The app checks the ticket with the key's public key and keeps its own session. The app never sees the server's cookie, and the server holds no app code or data.

**site.json's `recursicachat.app_tickets` lists the apps.** For example:

```json
"app_tickets": [
  { "name": "reports", "label": "Reports", "url": "https://recursica-reports.example.ts.net" }
]
```

- **`name`:** 1 to 32 lowercase letters, digits and `-`, each app once. The app's tickets name the app (`aud`), and so does the app's public key file.
- **`label`:** the sidebar's name for the app, 1 to 40 characters, with no space at either end.
- **`url`:** the app's https address alone, with no path or query.
- **1 to 20 apps.** No block: the server shows no app links, and the ticket route answers 404.
- **The config check holds the server's own rules** (`appTicketsErrors` in `kit/render.mjs`), and `recursicachat/render.mjs` refuses to render with a bad list. The server turns the apps off when its list breaks a rule.

**`recursicachat/install.sh` writes the list and makes the key.**

- **The list:** `/etc/recursicachat/app-tickets.json`, `root:_recursicachat`, mode 440 (`appTickets` in `kit/render.mjs`). `run.sh` hands its text to the server as `CIRCLECHAT_APP_TICKETS`. With no block, `install.sh` removes an installed copy.
- **The private key:** `/etc/recursicachat/app-ticket.pem`, `root:_recursicachat`, mode 440, like the Google secret. `install.sh` makes it once, the first time site.json lists an app, with root's Node (`recursicachat/app-ticket-key.mjs generate`). The key is never printed, passed as an argument or put in the environment: `run.sh` names the file to the server in `CIRCLECHAT_APP_TICKET_KEY`. `install.sh` never replaces or removes the key, and it puts a wrong owner or mode right.
- **The public key:** `/etc/agent-cluster/app-tickets/<name>-ticket.pub.pem`, one file for each app in the list, all from the same key: `root:wheel`, mode 644, since a public key is public. The folder is `root:wheel` 755. The program that checks an app's tickets copies its file from there. `install.sh` prints the key's id (`kid`), the first 16 hex characters of the SHA-256 of the public key's SPKI DER, which each ticket names. A named server writes to `/etc/agent-cluster/app-tickets-<instance>/`.
- **`run.sh` starts the server with no app links** when it can't read the list or the key, or when the key isn't `root:_recursicachat` 440, and says why in the server's log.
- **An app taken out of the list keeps its public key file.** Remove the file by hand when no program reads it.

**Each app gets its own Tailscale Service,** never a path under the server's address, so the app's cookies, scripts and failures stay apart from the server's. The app's program listens on `127.0.0.1` alone. Tailscale serves it on 443, with TLS ending at Tailscale.

**The Service is named after its environment and the app, beside the server's own:** `svc:<environment>-<app>` next to `svc:<environment>-chat`. The cluster's own server is `svc:recursica-chat`, so its `reports` app is `svc:recursica-reports`, and Stu's explorer is `svc:recursica-explorer`. An environment's server is `svc:<env>-chat`, and its explorer `svc:<env>-explorer`. Each environment's app then has its own address, key folder (`app-tickets-<instance>`) and port, and never takes another server's tickets.

1. **A Tailscale admin makes the Service** in the admin console: Services, Add a Service, named as above (such as `recursica-reports`), port 443, with the control Mac as its host (by its tag). The tailnet policy grants the Service's tcp:443 to the same people as the server's own Service, and its auto-approvers approve the control Mac for it, or an admin approves the Mac in the console.
2. **The owner serves it,** as the owner's account, never with sudo, as the server's own Service is served:

   ```bash
   tailscale serve --service=svc:recursica-reports --https=443 http://127.0.0.1:<the app's port>
   tailscale serve advertise svc:recursica-reports
   tailscale serve status    # svc:recursica-reports, 443 to http://127.0.0.1:<the app's port>
   ```

3. **Add the Service to `security.serve`** in site.json, `{ "name": "svc:recursica-reports", "to": "http://127.0.0.1:<the app's port>" }`, so the nightly security check expects it ("The nightly security check").
4. **The app's port needs a loopback rule** for the account that listens on it, in `/etc/agent-cluster/loopback.d` ("Firewall rules on a Mac and on Windows").

**To change keys,** later: make a second key, give each app's program the new public key beside the old one (a program keeps several, by `kid`), point the server at the new key and restart it, then take the old public key away. The kit has no step for this yet: today `install.sh` keeps the one key it made.

**To turn the apps on or change the list,** change site.json, then:

```bash
sudo circlechat/recursicachat/install.sh   # app-tickets.json, the key once, the public keys and run.sh
sudo launchctl kickstart -k system/io.recursica.recursicachat
```

The server must be a version that knows `CIRCLECHAT_APP_TICKETS`. An older server ignores both settings.

### The RecursicaChat 2.0 server's service, backup and restore test

**`circlechat/recursicachat/` holds the server's own scripts and launchd jobs, for the control Mac.**
This is the start of phase 5: the kit installs the server that rc-sync.sh already configures.

| File                                                                   | What it does                                                                                          |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `run.sh`, `io.recursica.recursicachat.plist`                           | Checks the setup, waits for Docker, starts the server as `_recursicachat`                             |
| `io.recursica.recursicachat-colima.plist`                              | The server's own Colima VM, through `kit/colima-service.sh`                                           |
| `backup.sh`, `io.recursica.recursicachat-backup.plist`                 | The nightly backup, as root, at 03:30                                                                 |
| `restore-test.sh`, `io.recursica.recursicachat-restore-test.plist`     | The monthly test restore, as root, on the 1st at 05:00                                                |
| `stack-backup.sh`, `io.recursica.stack-backup.plist`                   | The nightly backup of the stack's own files, as root, at 04:00                                        |
| `stack-restore-test.sh`, `io.recursica.stack-restore-test.plist`       | Its monthly test restore, as root, on the 1st at 05:30                                                |
| `rc-deploy.sh`, linked as `/usr/local/bin/rc-deploy`                   | Puts the latest commit of the server's branch into service                                            |
| `rc-clear.sh` with `rc-clear.mjs`, linked as `/usr/local/bin/rc-clear` | Empties the server's work, and keeps a copy of what it removes                                        |
| `rc-snapshot.sh`, linked as `/usr/local/bin/rc-snapshot-<instance>`    | A demo environment's server only: saves its work and the listed programs' state, and puts a save back |
| `build-pdftext.sh`                                                     | Builds the PDF text reader's image for people's uploads, and records its ID                           |
| `lima-override.yaml`                                                   | The ports the server's Colima VM forwards to the Mac: `127.0.0.1` only, none below 1024               |

**Install them from root's kit checkout, with `sudo circlechat/recursicachat/install.sh`.**
`render.mjs` fills each template from site.json (`recursicachat.public_url`, `google_client_id`,
`google_domain`, `node`, `services`, `work_roles` and `app_tickets`) and from the installing account (its home folder, this kit and `$CC_DIR`). The
installer then copies only the files that changed. The installer first installs root's pinned tools
in `/opt/recursica-tools`: `restic` and `rclone` for the backups, and Colima, Lima and Docker's command
for the server's VM ("The kit checkout" describes the copies). It loads a changed backup or restore-test job at
once. It never restarts the server or its VM: it prints the command for that. It never touches the
data, the vault key, the Google secret or the restic password.

**The backup leaves out each agent's engine settings.** The server writes them at every engine start
(`server/src/agents/engines.ts`), with the agent's model proxy token in them: Hermes's `.env` and
`config.yaml`, OpenClaw's `openclaw.json` and OpenCode's `opencode.json`. The token is a stand-in, not
a provider key, and it lasts only while that engine runs. A restore loses nothing, because the next
start writes the files again. The guard then checks what is left, unchanged: no file named like a
key, and neither the vault key nor the restic password anywhere in the contents. The test restore
fails if a backup holds any of those settings.

**`build-pdftext.sh` builds the image that reads a PDF's text, and records its image ID, as the Hermes
image's ID is recorded.** People upload PDF, `.txt` and `.md` files to the server, and the server reads
a PDF's text in a container with no network, never in the server itself. The image is the app's
`images/pdftext`: `poppler-utils` from Alpine's own packages, on the official Alpine image pinned by
digest. The script refuses a base image that is not pinned by digest. It builds on the server's own
Colima VM, with `docker` run as the server's account, never as root. It checks that `pdftotext` and `pdfinfo` run with no network, and writes the ID to
`/opt/recursicachat/pdftext.image-id`. After that, `run.sh` refuses to start the server unless the
image matches the ID, and hands the server the ID, so the server runs exactly that image. Before the
first build, the server starts, and a PDF's text reads as unavailable. Run it after an `rc-deploy`
that adds or changes `images/pdftext`:

```bash
sudo /opt/recursicachat/bin/build-pdftext.sh
sudo launchctl kickstart -k system/io.recursica.recursicachat
```

**`sudo rc-deploy` puts the latest commit of the server's branch into service, and puts the previous
one back on any failure.** It prints one summary line; each step's output goes to
`/var/log/recursicachat/rc-deploy.log`.

1. **Build, as the server's build account, never as root and never as the person who ran sudo.**
   The build account, `_recursicachat_build`, is a hidden account with no shell, no password, and no
   `admin`, `staff`, `wheel` or `docker` group. `install.sh` makes it once. It builds in its own home,
   `/opt/recursicachat-build`, mode 700, which no person's account can write, with its own npm cache
   there. Its Node is `recursicachat.node`, which must be root's, with no write for others. Each build
   step runs as that account with a clean environment, behind a guard: a step that runs as any other
   account stops the deploy before anything changes. It clones the branch and repository the running
   app's `REVISION` names, at the commit it was given (`--from`) or the branch's latest, then runs
   `npm ci --ignore-scripts`, so no dependency's install script runs, both type checks, the web build,
   and `npm prune --omit=dev`. The stage gets a new `REVISION` and a SHA-256 manifest of every file.
   Before root takes the build, every file in the build folder must be the build account's, and
   `REVISION` must name the build account as its builder. The branch's tests ran in its pull requests'
   checks. The same commit as the running one changes nothing.
2. **Swap.** It stops the server, keeps the running app as `app.prev`, and unpacks the stage, which the
   build account packs. The app is root-owned, with no write for the group or others and no setuid or
   setgid bit. Root writes nothing in the build account's folder.
3. **Check** the copy file by file against the manifest, and that it holds no absolute link.
4. **Start and check.** `/healthz` must answer `ok` within 3 minutes, and the new start must print the
   same sign-in and tools lines as the last start did.

A failure after the server stopped moves the new copy to `app.bad`, puts `app.prev` back, starts it and
checks `/healthz`. It makes no backup first: run the backup job before it when the data matters.

**`sudo rc-deploy --from <another server's app>/REVISION` builds the commit another server runs,**
instead of the branch's latest. A second server then runs exactly the version the first one runs,
such as `sudo rc-deploy-acme --from /opt/recursicachat/app/REVISION`. The commit must be on the
branch that `REVISION` names, and that branch and repository must be the running app's: a server
changes branch or repository only by hand. A server with no app yet gets its first one this way. It
is built and checked file by file the same way, then started with `/healthz` checked alone, since
there are no earlier start lines to compare. A first app that fails is stopped and kept as
`app.bad`, with nothing to put back.

**`sudo rc-clear` empties the server's work, for a fresh start while agents are built.** It prints one
summary line, with the counts of what stays and the path of the copy. Each step's output goes to
`/var/log/recursicachat/rc-clear.log`.

**Only the cluster's own server and a demo's have `rc-clear`.** A client's server (`site.kind` client),
a sealed one (`site.sealed`) and one set to archive only (`recursicachat.archive_only`) keep all their
work, archived, never deleted. `recursicachat/render.mjs` (`clearServer`) renders no `rc-clear.sh` for
them, and no `rc-clear.mjs` unless `rc-snapshot` uses it. `install.sh` removes a copy and link an
earlier kit installed there. A copy that is left anyway refuses at its start and changes nothing.

- **The work:** every chat with its members and read marks, messages, tasks and plans with each
  task's progress line, the person who last set its status, its comments, the answer that moved it on, its description and the step that stopped on it, agents' status messages with the Stop and Background requests people made on them, files and the text read from them, deliveries, service requests, approvals, engine sessions, chat memories and
  trigger runs.
- **The work outside the database:** each agent's Watch view and working folder. The server keeps an
  agent's Watch view in `agents/<id>/session.log.jsonl` in its data folder, and reads the view back
  from that file after a restart, so a clear that left it would show the earlier runs again. An
  agent's working folder is `agents/<id>/home/work`.
- **Each Hermes agent's history,** in its Docker volume (`cc-<id>-hermes`): its conversations
  (`state.db` with its `-wal` and `-shm`), `sessions`, `logs`, `pending_messages`,
  `runtime/active_sessions.json`, its own boards and projects (`kanban`, `kanban.db`,
  `projects.db`), past scheduled runs (`cron`) and its caches. `rc-clear.mjs` lists them in
  `HERMES_HISTORY`. Its settings (`config.yaml`, `.env`, `SOUL.md`), skills, the curator's copies,
  memories, plugins and Hermes's runtime files (`state/`, the gateway's files) stay, in
  `HERMES_KEPT`. An entry on neither list stays too, with a note in the log.
- **What stays:** people with their profiles and work roles, agents and the rest of their folders
  (an engine's settings), the vault, apps and access, service accounts, triggers, the tool log, the
  audit log and the cost totals. `rc-clear.mjs` lists every table. No table is dropped.
- **The audit log is never emptied.** The server's `audit_log` table holds a row for each person
  removed, chat archived, agent deleted, role changed and agent setting changed: who, what and when.
  `rc-clear` keeps every row, and its check before the commit fails when a row is gone. A
  `rc-snapshot restore` on a demo's server puts back the save's whole database, and with it the
  audit log as it was at the save. The rows since the save stay only in the copy the restore makes
  in `/var/root/rc-work-<time>/`, which goes after 7 days.

1. **Check, before anything changes.** `rc-clear` refuses when a trigger, a bridge or a chat grant
   points at a chat, because each would then point at a deleted chat. It also refuses when the
   database has a table `rc-clear.mjs` does not list. A newer server made that table, and
   `rc-clear.mjs` must first list the table as work or as kept. The kit's CI catches such a table
   before a deploy: the `rc-clear tables` job reads every table the server's code creates on the
   fork's branch (`node rc-clear.mjs schema <server/src>`), on each kit pull request and each
   morning, and fails on a table neither list names. `sudo rc-deploy` runs the same check on the build it is about to
   install, and prints a warning naming each table before it swaps the app in. The deploy goes on.
2. **Stop** each program that drives an agent, then the server. Each agent's engine is a container
   the server started, and it stops with the server: `rc-clear` waits until none runs on the
   server's Docker, or starts everything again and deletes nothing.
3. **Copy** the database, the stored files, the agents' Watch views and working folders, each Hermes
   agent's history (`hermes-<volume>.tar`) and each program's state to `/var/root/rc-work-<time>/`,
   a folder only root opens. Then delete the copies
   older than 7 days.
4. **Delete the work's rows**, children first, in one transaction. The transaction checks that every
   kept table has the rows it had, and undoes itself otherwise.
5. **Remove** the stored files and the Watch views' files, empty each working folder and each Hermes
   agent's history (a folder stays, empty), and clear each program's state. Short containers from
   Hermes's own image, with no network, read and empty each volume; only the emptying one mounts it
   to write. A link in an agent's folder is never followed or removed.
6. **Start** the server, wait for `/healthz`, then start each program.

A failure before step 4 ends deletes no work: the server and the programs start again. A failure
after step 4 is in the summary line, with the copy's path.

**The programs come from `recursicachat.services` in site.json.** `rc-clear` stops and starts each
entry's `job`, and copies and clears each entry's `state` folder. An entry with no `job` keeps
running, with its state. Run `install.sh` again after a change to either setting.

**To put a copy back,** stop the programs and the server. Then, from the copy's folder:

- Copy `circlechat.db` over the server's database, owned by `_recursicachat`. Remove the `-wal` and
  `-shm` files beside the database.
- Copy `files/` into the data folder.
- Copy `agents/` into the data folder: each agent's Watch view and working folder.
- Unpack each `hermes-<volume>.tar` into that volume's `home/`, with the server stopped.
- Copy each `state-<name>/` into that program's state folder.

Then start the server and the programs.

**`sudo rc-snapshot-<inst>` saves a demo environment's server and the listed programs' state, and puts a save back.**
A demo uses it to start from the same point each time. It prints one summary line, and each step's
output goes to `/var/log/recursicachat-<inst>/rc-snapshot.log`.

```bash
sudo rc-snapshot-<inst> save    /var/root/demo-saves/<inst>/<name> <program>...
sudo rc-snapshot-<inst> restore /var/root/demo-saves/<inst>/<name> <program>...
```

- **Save and reset are for a demo environment's own server only.** That server is a named server,
  instance `<inst>`, of a stack whose `site.kind` is `demo`. The install gives no other server
  `rc-snapshot`. RC, the cluster's own server, never gets one, because the team works there and a
  restore would wipe the team's work. The install removes a copy and a link an earlier kit put on
  another server. The script refuses RC too, by its missing instance or by RC's folder, job or port,
  and refuses a server of any other kind. A refusal changes nothing.
- **The save's folder** is a real folder directly in `/var/root/demo-saves/<inst>`, root's own,
  mode 700. The save is `<folder>/rc`. A save goes only into a folder with no `rc` yet.
- **Each `<program>` is a listed program:** the name of an entry in `recursicachat.services` that has
  a `job`. A name that is not one is refused.
- **A save holds** what `rc-clear` copies aside: the database, the stored files, each agent's Watch
  view and working folder, and each Hermes agent's history. It also holds each listed program's
  `state` folder and `kev_labels` folder. `manifest.txt` comes last, with each file's SHA-256, size
  and path, and a `program <name>` line for each listed program.
- **Both commands need a pause.** The environment's programs hold at its pause,
  `/opt/recursica-runs/<inst>/pause`, or at the Mac's, `/opt/recursica-runs/pause`. Either one counts
  when it is a file that root owns, with one name: a hard link pauses nothing. Another environment's
  pause never counts. Each listed program must also have paused:
  `/opt/recursica-runs/<inst>/<name>.paused`, one line of JSON with a `pid`, names a process that
  runs. A program writes that file once its step has ended, so `rc-snapshot` never stops a listed
  program in the middle of a step. A listed program that launchd does not run needs no file. Without
  the pause, both commands refuse and change nothing.
- **`save`** checks, stops each program and then the server, copies into `<folder>/rc`, writes the
  manifest, and starts the server and the programs. A failure removes `<folder>/rc` and starts
  everything again.
- **`restore`** refuses a save whose files differ from its manifest, and a save of other programs
  than the ones listed. It stops each program and then the server. It copies the current state to
  `/var/root/rc-work-<time>/`, the same way a save is made, and deletes the copies older than 7 days.
  Then each account puts its part of the save in place, and the server and the programs start.
  A state file gets mode 0600 and a Kev label file 0640. Each folder keeps its owner and mode.
- **A restore that fails after its stop starts nothing.** It names the step and the copy of the
  state before the restore, and exits with 3. Run the same restore again: it puts every file in
  place again, and a stopped program needs no `.paused` file. To go back to the state before the
  restore, move that copy into a save's folder as `rc`, and restore it.
- **Programs that aren't listed** are stopped and started, and keep their state.
- **`rc-snapshot` refuses while `rc-deploy` or `rc-clear` runs,** and `rc-clear` refuses while
  `rc-snapshot` runs.

### A second RecursicaChat 2.0 server on the same Mac

One Mac can run a second server beside the first, for a stack whose data must stay apart from it. The second server shares no folder, account, key, port, job, Colima VM or command with the first. Name it in its stack's site.json:

```json
"recursicachat": {
  "instance": "acme",
  "backups": false,
  "url": "http://127.0.0.1:3200",
  "gateway_listener_port": 3201
}
```

- `instance` is 2 to 16 lowercase letters and digits, starting with a letter. `colima`, `backup` and `build` are refused, because the first server's jobs already use the first two labels, and its build account and folder use the third.
- `backups` must be `false`. The backup jobs would write to the first server's repository, so a named server has none.
- `url` and `gateway_listener_port` are the server's own ports, on 127.0.0.1. Neither may be 3100 or 3101, the first server's ports, and the two must differ.
- `app` and `data` may be left out. If set, they must be the named server's folders.

A client or demo stack (one with `site.tenant`) may have a RecursicaChat 2.0 server only if it names its own this way, since the first server serves the cluster's own stack. Such a stack may then set `site.gateway_local_port`, the port on the Mac's 127.0.0.1 where its server reaches its own gateway. Pick a port no other stack's gateway uses. With the port, the stack's gateway runs under an account of its own ("A client or demo stack's gateway").

Every name but the Colima profile then carries the instance. For `acme`, those names are:

| What                                     | The first server                        | The `acme` server                                                                                  |
| ---------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Folder                                   | `/opt/recursicachat`                    | `/opt/recursicachat-acme`                                                                          |
| Keys                                     | `/etc/recursicachat`                    | `/etc/recursicachat-acme`                                                                          |
| Logs of rc-deploy, rc-clear, rc-snapshot | `/var/log/recursicachat`                | `/var/log/recursicachat-acme`                                                                      |
| Account                                  | `_recursicachat`                        | `_recursicachat_acme`                                                                              |
| launchd jobs                             | `io.recursica.recursicachat`, `-colima` | `io.recursica.recursicachat-acme`, `-acme-colima`                                                  |
| Colima profile                           | `recursicachat`                         | `rc`                                                                                               |
| Commands                                 | `sudo rc-deploy`, `sudo rc-clear`       | `sudo rc-deploy-acme`, `sudo rc-clear-acme`, and `sudo rc-snapshot-acme` for a demo stack's server |
| Build account                            | `_recursicachat_build`                  | `_recursicachat_acme_build`                                                                        |
| Build account's home                     | `/opt/recursicachat-build`              | `/opt/recursicachat-acme-build`                                                                    |

**A named server's Colima profile is `rc`, short on purpose.** Lima keeps a VM's sockets in `<home>/.colima/_lima/colima-<profile>/`, and the longest, ssh's control socket, adds 16 characters after `ssh.sock.`. A Mac refuses a socket path of 104 characters or more, and the VM then never starts: Colima retries every 30 seconds and logs that the instance name is too long. With the profile `recursicachat-<name>`, a 9-letter name reached 104. A profile names a VM only inside its own account's home, and each server has its own account, so every named server can use `rc`. A named Forgejo's profile is `fj`, and a sealed stack's gateway's is `gw`. The first server and the first Forgejo keep the profiles they have, so their VMs stay the same VMs. `kit/colima-paths.mjs` works out the longest socket path, and the render fails, naming the path and its length, when one would pass 99 characters. With a 16-letter name, the longest path is 90 characters.

`recursicachat/render.mjs` writes the names to `instance.env`. `install.sh` reads that file line by line, takes only the names it expects, and refuses any other line, so nothing in the file runs. Without `instance`, every file renders as before, and each server works as before.

The install makes neither the server's account nor its folder, though it makes the build account and its home. Make the account and the server's folder, its `home` and `data`, and its Node at `node/v24.22.3`, before the first `install.sh`, as for the first server. Its first app comes from `sudo rc-deploy-acme --from /opt/recursicachat/app/REVISION` after the first `install.sh`: the version the first server runs. `install.sh` renders with the first server's Node, which only root can change.

**The agents, services and sessions of a named server.** `rc-sync.sh`, `rc-service.sh`, `rc-session.sh` and `rc-check-agent.sh` take the stack's site.json in `SITE`. They read the server's names from it: its folders, its Colima VM's Docker socket and its address (`kit/rc-server.sh`). For a named server, each script runs as root only. It reads site.json and the kit's files as `OWNER`, and nothing else as the owner. So the owner's account never touches the server's data, its keys, or its agents' and programs' gateway keys. A named server may belong to a sealed stack whose data the owner must never read. Run as the owner, each script stops and prints the command to run instead.

```sh
sudo OWNER=$(id -un) SITE="$HOME/tenants/acme/stack/site.json" circlechat/rc-sync.sh
sudo OWNER=$(id -un) SITE="$HOME/tenants/acme/stack/site.json" circlechat/rc-service.sh
sudo OWNER=$(id -un) SITE="$HOME/tenants/acme/stack/site.json" circlechat/rc-session.sh --once
sudo OWNER=$(id -un) SITE="$HOME/tenants/acme/stack/site.json" RC_CHECK_EMAIL=agent-check@example.com circlechat/rc-check-agent.sh <handle>
```

- **A stack whose files are root's alone needs no `OWNER`.** Run as root with `OWNER` unset, each script reads site.json and runs the kit's own steps as root, and nothing as the owner. It does so only when no other account can change what root reads: `SITE` is a plain file of root's that neither a group nor another account can write, in a folder of root's likewise, and so are `KIT_NODE` and every file in the kit's `circlechat` folder, such as root's verified copy of the kit. Otherwise it stops and names the path another account can change (`kit/rc-server.sh` `rc_reader`). An installer that writes a sealed stack's site.json as root, mode 600, runs them this way: `sudo SITE=/opt/acme-environment/site.json KIT_NODE=/opt/node/v24.22.3/bin/node /opt/recursica-kit/current/circlechat/rc-sync.sh`.
- **`setup-host.sh` runs them the same way.** For the stack, it runs the sync with sudo, installs the hourly sync and the session job as root, and sets up the services, each with the stack's own `CC_DIR` and `SITE`.
- **The gateway keys go to the stack's own gateway.** `GW_STATE`, the gateway's state folder, is the caller's `GW_STATE` when set, then `$CC_DIR/gateway-state` when the caller sets `CC_DIR`, and otherwise the `gateway-state` folder beside the stack's site.json. It is never the cluster's own stack's folder by default. A stack whose gateway state is somewhere else, such as one whose files the owner doesn't own, passes `GW_STATE`. The gateway's address comes from the stack's `site.gateway_local_port`, as for the first server.
- **`install.sh` takes the same `GW_STATE`.** It copies the gateway listener's key, `rc-tasks.key`, from that folder, and from `$CC_DIR/gateway-state` when the caller doesn't set it, as before. For a stack whose gateway state is somewhere else, run `sudo GW_STATE=<the folder> SITE=<the stack's site.json> circlechat/recursicachat/install.sh`.
- **The skills step uses the named server's own Colima VM**, at `/opt/recursicachat-acme/home/.colima/rc/docker.sock`.
- **The kit adds no agent to a named server, and signs in to it as no one.** Only an admin adds an agent, on the server's Add an agent form. For an agent in site.json that isn't on the server yet, `rc-sync.sh` prints what the admin enters, then skips the agent with no other setting. First it makes the agent's own provider, `gw-<handle>`, with the agent's own gateway key, because the form lists only the server's providers. The lines name the agent's name and handle, the engine, the sandbox, how much it does on its own, and the monthly budget, which is on the agent's page. For the model, the admin picks the agent's own, `gw-<handle>:<model>`, and adds no provider. Every other `gw-` provider is another agent's key, and an agent whose model names no provider runs on the server's first provider. The server's CLI changes only a provider it made, so a `gw-<handle>` an admin adds in the app stops the sync for that agent until the admin removes it. A skipped agent is no failure. Once the agent is on the server, the next sync gives it its own provider and gateway key, marks it managed, and sets its five settings and starters.
- **An admin sets up the knowledge MCP server too.** The sync never signs in as the knowledge block's `builder`. With a `recursicachat` caller in the stack's `knowledge` block, it reads the server's database as root and prints each step an admin takes in Settings > MCP servers. The admin adds the server at that block's port, with the key in the file the step names, and grants it to the caller's agents alone. The kit can't see a key an admin entered, so after a new key the admin replaces the server's AUTHORIZATION secret.
- **Sessions are for member accounts only.** `rc-session.sh` and `rc-check-agent.sh` read the account's role from the server's database as root (`kit/rc-member.mjs`). They make no session for a builder, an admin or an owner. `rc-service.sh` still makes a program's service account and token through the server's CLI, for agents already on the server.
- **The first server keeps its behavior in this change.** Its sync still registers the knowledge server with the builder's session, and fails for an agent missing on the server. A later change brings the same rule to every server.
- **The vault key is the server's own.** The config check refuses a `recursicachat.vault_key_file` in the first server's folders. Use one such as `/etc/recursicachat-acme/master.key`.
- **The agent check runs as root too,** from a member account, so no process of the owner's account holds its session. It prints the agent's replies to whoever runs it. On a sealed stack, run it only where the stack's data may be shown.

Without `instance`, each script runs as before: as the owner or as root, with the first server's names and `$CC_DIR/gateway-state`. `rc-check-agent.sh` without `SITE` takes `RC_URL`, `RC_APP` and `RC_DATA` from the environment, or their defaults, as before.

### The stack's own files: site.json and the workspace

**`stack-backup.sh` backs up the stack's `site.json` and the agents' shared workspace each night.**
The workspace (`~/recursica-workspace`, or `~/circlechat-workspace` before a person moves the folder)
holds the app the preview serves and the agents' files, such as Barb's review notes. CircleChat 1.x's nightly
backup was their only backup, and that backup is gone. The server's own backup holds only the server's data.

- **Its own restic repository, `stack-files`,** on the same backup remote (`backup.remote` in
  site.json), with its own retention and its own restore test. Purging or rebuilding the server's
  repository never touches it.
- **The server's restic password,** `/etc/recursicachat/restic.password`: one password to keep for
  both repositories.
- **Left out:** each `node_modules` folder, which npm makes again, and each `.env` file. A file named
  like a key, or one that holds the value of the vault key or the restic password, stops the backup.
  restic keeps a link as a link and never follows one.
- **`stack-restore-test.sh`,** on the 1st of each month, restores the newest snapshot into a folder
  only root opens. It checks that every file came back, that `site.json` passes the kit's site
  check, that the app is there, and that no secret is in it. It posts the result in the
  stack's Slack channel.

To restore by hand: `restic restore --tag stack-files latest --target <folder>`, with
`RESTIC_REPOSITORY=rclone:<backup.remote>/stack-files` and the server's restic password.

### Posts, results and the morning summary

**Every post logs how it went.** Most jobs post only when something goes wrong, so a quiet channel
can't tell "all fine" from "posting is broken". Each post's result goes to the log of the job that
posted it, never to `/dev/null`:

- **A stack's own posts** (`kit/slack.mjs`, for the backups and restore tests): "slack: posted to the
  stack's channel (ts …)", or "slack: the post failed: <Slack's error>".
- **The cluster's posts** (`cluster/channel.mjs`, for the cluster agent, the updater, `post.mjs` and
  the reminders): "slack: posted info to the cluster's channel (ts …)", or Slack's error, or "no
  answer from Slack". `post.mjs alert "<text>"` posts a message marked red, with no buttons, for a
  problem a person must look at, such as an adapter release whose provenance doesn't match.

**Each backup and restore test also logs a success line and records its result** in
`/var/lib/agent-cluster/jobs/<job>.json` (`kit/job-status.mjs`): ok or failed, the time, and a short
detail such as the snapshot and the file count.

**Each morning, the updater posts a summary in the cluster's channel** (`cluster/daily-summary.mjs`),
at its first hourly run from 07:00 in the cluster's time zone: the night's two backups with their
snapshots and times, the last two restore tests, on the control Mac the night's security check
("The nightly security check"), and each job that failed or didn't run on time. A
daily job is late after 27 hours, a monthly one after 31 days and 3 hours. A missing summary means
posting broke. Only the jobs installed on the computer are listed, so a computer without them posts
none. On the control computer, the summary also adds the note of each program with
`health_report`, and posts a note even without jobs ("A health report's usage export"). The control
computer's summary ends with the key and app inventory ("The key and app inventory"). On each
computer, the summary repeats one line for the macOS or Windows updates that wait for a person to
install them ("macOS and Windows updates"), and posts that line even without jobs.

To test each path with one post:

```sh
sudo bash -c 'set -a; . /etc/agent-cluster.conf; . /etc/agent-cluster.env; set +a; node "$KIT/circlechat/cluster/post.mjs" info ":test_tube: Test post through the cluster path"'
CC_DIR=~/recursica-stack node ~/recursica-knowledge/circlechat/kit/slack.mjs ":test_tube: Test post through the stack path"
```

### The key and app inventory

**The control computer's morning summary lists every key the cluster holds** (`cluster/key-inventory.mjs`).
The section starts with a count of the lines that need a look, then has up to four groups:

- **GitHub Apps.** Each app the kit runs, from `github_apps` and `data.github_app`, and each app in
  `key_inventory.github_apps`. A line shows the repos and permissions the app's installation has on
  GitHub, and the key file's owner and mode.
- **Deploy keys.** Each read-only deploy key in `key_inventory.deploy_keys`. A line shows the key's
  repo, its SHA256 fingerprint, and the key file's owner and mode. The group is left out when
  site.json lists no deploy key.
- **Gateway keys.** Each handle the gateway knows, with its routes, its caps and the day its key was
  issued. A program's line also shows its key file's owner and mode.
- **Fine-grained tokens.** Each token in `key_inventory.tokens`, with its expiry date.

**A line needs a look when:**

- a token expires within 30 days, has expired, or has no expiry date;
- a key file is missing, is a link, or has another owner or mode than it should;
- a deploy key's `.pub` file is missing, or holds another key than the private key file;
- a deploy key is not on its repo on GitHub, or is write-enabled there;
- a repo in `deploy_keys` has another deploy key that site.json doesn't list, or a write-enabled one;
- an installation reaches a repo site.json doesn't list, misses one it does, reaches every repo of its
  account, has other permissions than site.json gives it, or is suspended;
- the gateway holds a key for a handle its config no longer has;
- GitHub can't be asked.

**The owner and mode each key file should have:**

| Key file                                                                 | Owner                 | Mode               |
| ------------------------------------------------------------------------ | --------------------- | ------------------ |
| A kit app's key, `/var/lib/agent-stacks/github-apps/<stack>/<agent>.pem` | root                  | 0600               |
| A program's gateway key file                                             | the program's account | 0400               |
| A file in `key_inventory`                                                | the entry's `owner`   | the entry's `mode` |

**No secret is printed, logged or posted.** The updater reads an app's key only to sign in to GitHub.
To list an installation's repos, the updater asks for a token with Metadata read and nothing else, and
revokes the token after the list. The updater never reads a deploy key's private key file:
`ssh-keygen -y` gives the key's public key, and the summary shows only the fingerprint. The summary
shows no key, token or hash.

**GitHub has no API that lists a person's fine-grained tokens, so site.json names each one.** Copy the
expiry date GitHub shows when the token is made:

```json
"key_inventory": {
  "github_apps": [{ "name": "reader", "slug": "acme-reader", "app_id": 1, "installation_id": 2,
                    "repos": ["acme/notes"], "permissions": { "contents": "read" },
                    "key": "/opt/example/reader.pem", "owner": "_example", "mode": "0400" }],
  "deploy_keys": [{ "name": "harness-deploy", "repo": "acme/example-harness",
                    "key": "/opt/example-build/.ssh/harness-deploy", "owner": "_example-build", "mode": "0600" }],
  "tokens": [{ "name": "example-cli", "expires": "2027-01-31", "used_by": "gh on the control computer" }]
}
```

- **`expires: null`** marks a token with no expiry date. The summary flags it every day.
- **`file`, with `owner` and `mode`,** names a file that holds the token alone. The updater then checks
  the file, and asks GitHub for the token's real expiry date. The updater sends the file's text only
  when the text has a fine-grained token's form, `github_pat_…`, and only to `api.github.com`. A date
  that differs from site.json gets a line saying so.
- **`deploy_keys`** names each read-only deploy key: its repo, its private key file, and the file's
  owner and mode. The public key sits beside the private key, in a file with the same name and `.pub`.
- **The config check refuses** a key or token file that its group or others can read, and an entry for
  one of the kit's own apps.

**A deploy key's line needs an app that can list the repo's deploy keys.** GitHub lists a repo's
deploy keys only to a token with Administration read on the repo. The updater picks the first app in
`github_apps` or `key_inventory.github_apps` with two settings:

- the repo is in the app's `repos`;
- the app's `permissions` has `"administration": "read"`.

The updater asks that app for a token with Administration read on the one repo, and nothing else.
The updater revokes the token after the list. Without such an app, the line says GitHub can't be
checked, and names the repo. Every permission an app has covers every repo in the app's installation.
So give Administration read only to an app whose other permissions may reach the repo too.

**GitHub puts one deploy key on one repo only.** GitHub refuses a key that is on another repo already.
So a key found read-only on its repo can read that repo and no other.

After a new token, change its date in site.json through the stacks repo. After a new app, add it to
`key_inventory.github_apps`, unless the kit runs it.

### A session for a program outside the server

**A program that uses the RecursicaChat 2.0 server's API from outside gets a member session from
`circlechat/rc-session.sh`, never a password or an admin account.** The server has no API token for a
program. Its root-only CLI makes a session for a member account, at most 60 minutes long, and
refuses one for an owner or an admin. List each program in site.json:

```json
"recursicachat": {
  "sessions": [{ "email": "program@example.com", "account": "_program", "file": "/opt/program/run/session" }]
}
```

- **`setup-host.sh` installs the job `rc-session`, as root.** Every 45 minutes it makes a 60-minute
  session for each entry, so the file always holds a session that works.
- **The file belongs to the entry's account, mode 400, in the account's own run folder.** The job
  refuses a folder the program's account or anyone else could change, so root never writes through a
  link. The run folder is `<base>/run` beside the account's home `<base>/home`, and the job never
  replaces a file another account owns (`kit/run-folder.mjs`, as for a service's token). The token goes from the CLI straight into a new file that then takes the old file's place in
  one step. No argument, variable or output line holds it.
- **A failure keeps the old file**, says why in the job's log, and the job tries again after a
  minute. The server refuses a session for an owner, an admin or a deactivated account.
- **The program reads the file again when the server answers 401**, and sends the token as
  `Authorization: Bearer <token>`, with no cookie.
- `rc-session.sh --once` makes each session once and stops.

### A program that drives an agent

**A program that decides what an agent is asked gets a service account, not a person's session.**
The server marks the agent as driven by that service. Then every message that would wake the agent,
from people, other agents and triggers, goes to the program instead, and only the program's own
messages reach the agent. The program works in any chat the agent is in, without being a member: it
posts one-line notes people see, sends the agent its instructions, and writes the detail in the
agent's Watch view. The agent's own instructions don't change, so the same agent works anywhere
without the program. List each program in site.json:

```json
"recursicachat": {
  "services": [{ "name": "example-service", "agents": ["designer"], "account": "_program", "file": "/opt/program/run/token" }]
}
```

- **`setup-host.sh` runs `circlechat/rc-service.sh` as root.** Through the server's root-only CLI it
  makes the service account, drives exactly the agents listed (an agent no longer listed answers
  for itself again), and writes the service's token into the file.
- **Install the program first, then run `setup-host.sh`.** The program's installer makes the entry's
  account and the root-owned folder for `file`. Until the account exists, `rc-service.sh` skips the
  entry with one line, `<name>: skipped: there is no account <account> yet`, and the run still
  passes, so site.json can list a program before the program is installed. The next run after the
  install sets the entry up. `--rotate <name>` for an entry with no account fails.
- **A token doesn't expire**, so the script makes one only when the file is missing or empty, or the
  server has no token for the service. `sudo OWNER=$(id -un) circlechat/rc-service.sh --rotate
<name>` makes a new one, and the old one stops working at once.
- **The file belongs to the entry's account, mode 400, in the account's own run folder**, written
  the same way as a session file: the token never passes through an argument, a variable or an
  output line. The service's gateway key file sits beside it, under the same rule.
- **Root writes a key, token or session file only in the account's own run folder**, `<base>/run` beside the account's home `<base>/home`, as the computer's account directory gives it, such as `/opt/recursica-example/run` for an account whose home is `/opt/recursica-example/home` (`kit/run-folder.mjs`). The run folder and `<base>` must be root's, with no write for the group or others. Root never writes in another folder of root's, and never replaces or removes a file another account owns, a link or anything but a plain file. site.json names the file, and a person's account may be able to change site.json, so the path alone is never enough. An account whose home is anything else, such as a person's `/Users/<name>`, has no run folder, and its entry keeps its old file and fails with the reason.
- **The token works only on the server's `/api/service/*` routes, and only from the server's own
  computer**, straight to the server: never from a browser or through Tailscale. The service sees
  only the chats its agents are in.
- **An agent has at most one service.** To hand an agent back to the people who use it, take it out
  of the entry and run the script again. Revoking the service's token on the server (`cli.ts
service-revoke`) also stops the service driving its agents.
- **An entry may name `kev_labels`, the folder where the program writes Kev labels,** such as
  `"kev_labels": "/opt/program/kev-labels"`. The hourly push sends them to `data.repo` for a
  person's review (see "Kev's review data"). The config check takes a full path only, on the
  cluster's own stack with `data.repo` set, or on a client or demo stack with a gateway of its own
  that isn't sealed and has no `data.repo`, where the labels stay ("A client or demo stack's
  gateway"). The check refuses a folder in the server's folders, in the
  entry's `state`, in another entry's label folder, or in a checkout or stack folder, such as
  `recursica-knowledge`, `recursica-stack` or `recursica-workspace`. The folder belongs to the
  entry's account and the group `staff`, mode 0750.
- **An entry may also name the program's `job` and `state`, for `sudo rc-clear` and `sudo rc-snapshot` only.** `job` is the
  program's launchd job, such as `"job": "io.example.program"`. `state` is the folder that holds only
  the program's state, such as `"state": "/opt/program/home/state"`, and it belongs to the entry's
  account. `rc-clear` deletes everything in that folder, after copying it aside.
- **An entry with `state` may also set `"health_report": true`.** The program then gets each day's
  usage in `<state>/usage/<day>/`, and its note goes in the morning summary ("A health report's
  usage export").

**A program that asks a model directly gets a gateway key of its own,** from a `gateway` block in the
program's entry. A program asks a model directly for a short check, such as a yes-or-no question about
an agent's answer, instead of running an agent turn:

```json
"recursicachat": {
  "services": [{
    "name": "example-service", "agents": ["designer"], "account": "_program", "file": "/opt/program/run/token",
    "gateway": { "routes": ["judge"], "max_parallel": 4, "daily_requests": 5000 }
  }]
}
```

- `routes`: the routes the program's key may use. Each route is one of site.json's `routes`, and
  lists cluster models only: the program's key never reaches a cloud model.
- `max_parallel`: the requests the key may have at once, from 1 to 64. Match the model server's
  parallel slots, such as an Ollama server's `parallel`.
- `daily_requests`: the requests the key may send each day, from 1 to 1,000,000. The day runs from
  midnight to midnight in the cluster's time zone, `site.timezone`, or the control computer's own
  time zone without `site.timezone`.
- The block needs `site.gateway_local_port`. The program asks the gateway at
  `http://127.0.0.1:<site.gateway_local_port>/v1`, with the key as `Authorization: Bearer <key>`.
- With a gateway block, the entry's name is at most 36 characters.
- `kev` (optional): the computers whose Kev-engine the program's key may reach, best first, such as
  `"kev": ["machine-2"]`. Each one is a node with `kev.port`, whose engine listens beyond the
  computer's loopback address: the gateway runs in Docker, so it can't reach an engine on another
  computer's `127.0.0.1`. The one exception is a Mac control computer: its engine may listen on
  `127.0.0.1`, and the gateway reaches it at `http://host.docker.internal:<kev.port>`, as LiteLLM
  reaches the Mac's Ollama. Kev's other callers on the Mac keep the engine's own address. The program sends Kev-engine's own requests to
  `http://127.0.0.1:<site.gateway_local_port>/v1/systemone` with its gateway key. The gateway sends
  each one to the first engine, with the engines' own key, `KEV_ENGINE_KEY`, in place of the
  program's key, and passes it to the next engine when one can't be reached or answers 429 or 5xx.
  So the program never holds the engines' key, and the program's two caps count these requests too.
  The spend log names the route `kev` and the engine, never a question or an answer. When no engine
  answers, its line is a 502 that names each engine's failure, as the answer to the program does. A
  program that hangs up first, such as a Kev run that stopped on another request's error, gets a 499
  line instead, so a cancel never reads as an engine down. Kev itself
  (`tools/quick-qa-analyst-kev`) works this way with `KEV_ENGINE_URLS` set to that address and `KEV_ENGINE_KEY` set to
  the program's gateway key.

**A program that only asks models leaves `agents` out.** Such a program, an eval for one, drives no
agent, so the server gets no service and no token for it, and its `file` is its gateway key file:

```json
{
  "name": "example-eval",
  "account": "person-a",
  "file": "/opt/example-evals/example-eval.gateway-key",
  "gateway": {
    "routes": ["judge"],
    "max_parallel": 4,
    "daily_requests": 5000,
    "kev": ["machine-2"]
  }
}
```

- `rc-service.sh` writes the key to `file`, the entry's account's own, mode 400. The folder must
  belong to root, with no write for the group or others, as for a token.
- **To revoke the key,** remove the entry from site.json and rerun `setup-host.sh`. The gateway then
  has no handle `svc-<name>`, and refuses the key at once. To drop the key's record as well, run
  `sudo node circlechat/kit/rc-gateway-key.mjs revoke <gateway-state> svc-<name>`, and delete the
  file. Neither step touches another entry's key or token.

How the gateway key works:

- **The key's gateway handle is `svc-<name>`.** The gateway lists the handle beside the agents'
  handles in `gateway.json`. `GET /v1/models` with the key lists exactly the block's routes. A
  request with the key runs outside any task, so only the cluster answers it, and the key gets no
  task key. An agent's handle never starts with `svc-`.
- **`rc-service.sh` issues the key** and writes the key to `<name>.gateway-key`, in the folder of
  the entry's `file`: the entry's account owns the key file, mode 400, in the folder that belongs to
  root, written the same way as the token. The key never passes through an argument, an environment
  variable or an output line. Before the file takes a new key, the script checks the key on the
  gateway's `GET /v1/models`, which must list exactly the block's routes. A key that fails the check
  is revoked, and the old file stays.
- **A rerun keeps the key** while the file holds the key the gateway records for `svc-<name>`.
  `--rotate <name>` makes a new token and a new gateway key, and the old key stops working at once.
  Without a gateway block, a rerun revokes the key `svc-<name>` still has and removes the key file.
- **The gateway answers 429 at once past either cap,** and never queues the request. The JSON error's
  `type` is `too_many_at_once`, with a `Retry-After` of 1 second, or `daily_limit`, which lasts until
  midnight in the cluster's time zone. The program decides how to wait, and a held request never sits
  in the gateway where the program cannot see the request. A request in flight counts until the
  answer ends or the program closes the connection, including a request that waits for a busy
  cluster. A request the gateway ends with 503 or 429 frees the slot at once.
- **Each request counts toward the day once the gateway admits the request,** whatever the answer.
  The gateway writes the day's count to `service-counts.json` in the `gateway-state` folder before the
  request goes on, so a restart keeps the count. A refused request does not count.
- **The spend log gets a line for each request,** as for an agent: the handle, the route, the model,
  the status and the token counts. A refused request gets a line with status 429 and the cap as the
  reason. The log holds no prompt and no answer.
- **The gateway must know the handle before the key works.** Change site.json, run `setup-host.sh`,
  which renders `gateway.json` and restarts the gateway, and `setup-host.sh` then runs
  `rc-service.sh`. Run `rc-service.sh` alone only when the running gateway already lists the handle.

## Forgejo: a git server on the control Mac

A stack whose repositories must stay on the cluster can have its own Forgejo, set up by `circlechat/forgejo/install.sh`. Forgejo runs from a pinned image (`forgejo/render.mjs`, `IMAGE`), in its own Colima VM, under its own hidden account. Its data stays in the account's home folder, mode 700.

**Sign-in is Google only, for one Google Workspace domain.** The rendered `app.ini` turns off the password form and password sign-in (`ENABLE_INTERNAL_SIGNIN`), passwords over the API (`ENABLE_BASIC_AUTHENTICATION`) and OpenID. A new account comes only through Google. `install.sh` adds the Google sign-in source with the `hd` claim required to be the domain, so a Google account from any other domain is refused. Nothing is visible without signing in, and every repository is private.

**Nothing leaves the computer but the sign-in itself.** Offline mode is on. Gravatar, mail, SSH, mirrors, migrations, federation, packages and the update check are off. Webhooks reach only the container's own loopback, and Actions take their actions from this server.

Set it up in site.json:

```json
"forgejo": {
  "instance": "acme",
  "url": "https://git-acme.example.ts.net",
  "port": 3300,
  "google_client_id": "123456-abc.apps.googleusercontent.com",
  "google_domain": "example.com",
  "admins": ["person-a@example.com"],
  "vm": { "cpu": 2, "memory": 4, "disk": 40 }
}
```

- `instance` is optional. Every name but the VM's carries it: `/opt/forgejo-acme`, `/etc/forgejo-acme`, the account `_forgejo_acme`, and the job `io.recursica.forgejo-acme-colima`. The VM's profile is `fj`, short for its socket paths, as a named server's is `rc`.
- `port` is Forgejo's port on the Mac's 127.0.0.1. Point the Tailscale Service for `url` at it.
- `admins` are made before their first sign-in, with a random 64-character password that is never shown and can't sign in. Each admin's Google account links to the admin by address on the first sign-in. Each address must be in `google_domain`.
- `vm` is the VM's size: cores, then GiB of memory and of disk. Each is read only when the VM is first made.

Then, as the owner:

1. Make an OAuth client of type "Web application" in Google Cloud, with `<url>/user/oauth2/google/callback` as its redirect address.
2. Put its secret in `<keys>/google-client-secret`, such as `/etc/forgejo-acme/google-client-secret`, owned by root, mode 400.
3. Run `sudo SITE=<the stack's site.json> circlechat/forgejo/install.sh`.

The script makes the account, the folders and Forgejo's own secrets. It makes the VM on the first run, then installs the VM's launchd job and starts Forgejo's container. Then it adds the Google sign-in source and the admins. It ends with `circlechat/forgejo/check.sh <port>`, which prints pass or fail. The check confirms that:

- Forgejo answers on 127.0.0.1;
- the explore pages and the API refuse a visitor;
- the sign-in and sign-up pages have no password field, and the sign-in page offers Google;
- the API refuses a password;
- no other address of the Mac answers.

Rerun the script after a change to the block or to the kit. A new image or a changed `app.ini` starts a new container. The data stays.

**The pf rules.** Forgejo's port is held by Lima's process, which runs as Forgejo's account. So a loopback rules file can say `listen <port> <account>`. Forgejo itself needs Google's sign-in hosts, so its account can't have a `local <account>` rule yet.

`ci/forgejo-settings.sh` runs the rendered `app.ini` in the pinned image on CI and runs the same check. It then turns password sign-in back on and opens the pages in a second Forgejo, which must fail the check.

**A trial's Forgejo is local-only** (`forgejo/render.mjs`, `localOnly`). No one signs in, and it is never served. Its block sets `port`, and `instance` and `vm` if needed. The site check refuses `url`, `google_client_id`, `google_domain` and `admins` on a trial. Its `app.ini` has no sign-in source and no sign-up (`DISABLE_REGISTRATION`), and takes only bot users' addresses, at `<instance>.invalid`. The agents use bot users' tokens. `install.sh` refuses a trial's Forgejo: the trial's own setup runs it inside the trial's VM, from the rendered `app.ini`. `check.sh <port> local-only` checks it, with the sign-in page offering no sign-in source in place of Google. CI runs a trial's Forgejo the same way, and the Google Forgejo must fail the local-only check.

## CircleChat 1.x is gone

**The kit no longer runs CircleChat 1.x, the chat server the agents once ran on.** The agents run on RecursicaChat 2.0. The kit runs none of 1.x's parts:

- CircleChat's containers and Compose project, and its database role for the gateway
- the agents' Hermes homes, `setup-agent.sh`, `sync-skills.sh` and the hourly `agents-sync` job
- the agent check, `check-agent.sh`, and its account
- the Slack notifier and its events, and the cloud-model requests in Slack
- the agents' outgoing filter, `cc-egress`, and the "Allow once", "Stop" and "Resume" buttons
- 1.x's boot job, its backup and test restore, and the release watcher

These stay: the gateway and LiteLLM, the job runners and their filter, the port-job path, the app preview, Kev and Kev's jobs, the GitHub token service, the RecursicaChat 2.0 jobs, the backups of the server and the stack's files, the cluster's services and the update job.

**A site.json with 1.x's settings still loads.** The config check prints one warning for each such setting, and nothing reads the setting:

- `site.circlechat`
- `site.check_account`
- `cloud_approvers`
- `notify.slack`, `notify.events` and `notify.people`

`notify.details` stays: it still keeps task titles and names out of a client stack's Slack posts. A pull request in the private repo of stacks can drop the warned settings later.

## Moving a computer off CircleChat 1.x's names

**`circlechat/migrate-off-1x.sh` moves one computer off CircleChat 1.x's names, once.** Until a person runs the script, the kit keeps the old names in every unattended job: the update job, the image refresh, the secrets helper, the cluster agent, the job runners and the RecursicaChat 2.0 jobs. `kit/stack-paths.sh` and `kit/stack-paths.mjs` pick each folder: the new folder when the new folder exists, else the old folder when the old folder exists, else the new folder.

| CircleChat 1.x's name                      | New name                        |
| ------------------------------------------ | ------------------------------- |
| `~/circlechat`, the stack's folder         | `~/recursica-stack`             |
| `~/circlechat-workspace`                   | `~/recursica-workspace`         |
| `~/tenants/<client>/circlechat`            | `~/tenants/<client>/stack`      |
| `circlechat_models`, the gateway's network | `gateway-models`                |
| `circlechat_default`, `circlechat_agents`  | none: the gateway needs neither |

A client or demo stack's networks carry the stack's name, such as `cc-acme_models` and `gateway-models-acme`.

**The moves interrupt running work, so no update job makes them.** Run the script in a terminal, as the account that owns the stacks:

```bash
./circlechat/migrate-off-1x.sh --dry-run
./circlechat/migrate-off-1x.sh
TENANT=<client> ./circlechat/migrate-off-1x.sh
```

`--dry-run` prints each step and changes nothing. A second run finds each step done, and changes nothing.

**On the stack's control computer, the script takes eight steps:**

1. **The quiet check.** The script refuses while RecursicaChat 2.0 isn't quiet: agent work is queued, or a person is online (`cluster/quiet.mjs`). The check runs as root.
2. **The containers.** The script removes the gateway's containers, the app preview and 1.x's leftover containers. Model requests stop until step 5 ends.
3. **The folders.** The script moves the stack's folder and the workspace. A link at each old name points to the new folder, so a job installed before the move keeps working.
4. **The network.** The script makes the gateway's network, `gateway-models`.
5. **The setup.** The script runs `setup-host.sh` by hand, with no hold. The gateway starts on `gateway-models`, each job gets the new folders, and 1.x's jobs go.
6. **1.x's networks.** The script removes `circlechat_default`, `circlechat_agents` and `circlechat_models`, each one only when no container uses the network.
7. **The server's jobs.** On a Mac with a RecursicaChat 2.0 server, the script runs `recursicachat/install.sh`, so the server's backup jobs use the new folders.
8. **1.x's files.** The script lists 1.x's files left in the stack's folder, such as `compose.yml` and `hermes-homes`. The script removes none of them. Keep a copy if one is wanted, then remove them by hand.

A real folder at both the old name and the new name stops the script before any change. Keep one folder, then run the script again.

**On a helper computer, the script only moves the folder,** which holds only site.json. Then run `setup-node.sh <computer>` and `install-cluster.sh <computer>` when the update job asks for them.

**The order:** the control computer first, then each helper. After the script, run each setup the update job's post names, on each computer. The links at the old names can go once nothing reads the old names, such as a copy step in the private repo of stacks.

## Hard-won lessons (read before debugging)

- **On WSL, keep WSL running.** WSL stops when no Windows program holds WSL open, and every service stops with WSL. `install-wsl-boot.ps1` starts WSL at boot and keeps WSL running, as "WSL at boot on Windows" describes. A task that runs as SYSTEM can't do this: each distro belongs to the account that registered it.
- **The gateway allows a key from each network it has.** `setup-host.sh` attaches the router's networks before the gateway starts: the models' network, and `jobs-egress` when the network exists. A network attached later counts too: a request from an address outside every known network makes the gateway read its networks again, at most every 5 seconds, before it answers `outside_cluster`.
- **Edit files in WSL (`~/…`), not the Windows copy (`C:\Users\…`).** Docker reads the WSL one.
- **Docker Desktop can't mount symlinks.** Use real directories.
