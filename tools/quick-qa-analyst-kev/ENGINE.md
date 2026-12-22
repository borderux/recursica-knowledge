# Kev-engine

Kev-engine is the model the QA decision model asks its questions of: [jaredpalmer/kev](https://github.com/jaredpalmer/kev),
an open-source model and server that speaks TypeSafe's System One API. The QA decision model (this program) is
the reviewer; it works with any System One-compatible server, including TypeSafe's hosted Jev.

## Which model

| Model    | Fits   | Notes                                            |
| -------- | ------ | ------------------------------------------------ |
| kev-0.8b | ~3 GB  | Proves the setup; too weak to trust.             |
| kev-4b   | ~9 GB  | What the evals ran on.                           |
| kev-9b   | ~18 GB | Too big for a 16 GB card. Runs on a Mac via MLX. |
| kev-27b  | ~66 GB | Needs an 80 GB NVIDIA card. No Mac path.         |

The card has to be free. On a shared GPU, another model server (FreeToken, Ollama with a model
loaded) is the usual reason Kev-engine fails with "CUDA error: out of memory".

## Install: the kit's way

On a cluster computer, the cluster kit installs Kev-engine. The kit is in the private
`borderux/recursica-cluster` repository (`circlechat/setup-node.sh`, and "Kev engines" in its
`circlechat/README.md`). The engine runs from a copy of the QA decision model code that root owns,
at a pinned commit, never from a person's checkout, and with model files whose SHA-256 site.json
lists. The same steps run on a Mac (Apple Silicon) and on Linux or WSL (NVIDIA).

The engine's entry in the node's `services` in site.json:

```json
{
  "name": "kev-engine",
  "kev": {
    "code": {
      "repo": "https://github.com/jaredpalmer/kev",
      "commit": "<40 hex>"
    },
    "model": "jaredpalmer/kev-4b@<40 hex>",
    "weights": {
      "jaredpalmer/kev-4b@<40 hex>": {
        "adapter_model.safetensors": "<64 hex>",
        "head.pt": "<64 hex>"
      },
      "Qwen/Qwen3.5-4B-Base@<40 hex>": {
        "model.safetensors-00001-of-00002.safetensors": "<64 hex>",
        "model.safetensors-00002-of-00002.safetensors": "<64 hex>"
      }
    }
  },
  "args": "--port 8009 --host 0.0.0.0",
  "env": { "KEV_FUSED": "0", "KEV_CUDA_GRAPHS": "0" },
  "secret_env": ["KEV_API_KEY"]
}
```

- **`kev.code.commit`**: a full commit id of the QA decision model repo, never a branch or a tag.
- **`kev.model`**: the model and its revision, a full commit id of the model's repo on Hugging
  Face. `https://huggingface.co/api/models/jaredpalmer/kev-4b/revision/main` shows the commit id
  of `main` as `sha`.
- **`kev.weights`**: each model the engine loads, the engine's model and the base model the
  engine's model is built on, with the SHA-256 of each large file. The base model and its revision
  must be the ones the QA decision model's loader asks for. For a file stored in Git LFS, Hugging Face lists the
  SHA-256 as `lfs.oid` at `https://huggingface.co/api/models/<org>/<name>/tree/<revision>`. Check
  each value against `sha256sum` of a download before it goes in site.json.
- **No `dir` and no `command`.** The kit builds the command:
  `/opt/recursica-kev/<commit>/venv/bin/python -m kev.serve --run <kev.model> <args>`.

What `setup-node.sh` does, before the engine's unit is installed:

1. **The copy.** In `/opt/recursica-kev/<commit>`: `git clone`, the commit checked out detached,
   then `uv sync --frozen --extra serve` from the repo's `uv.lock`, with uv's own Python in the
   copy. Then root takes the copy, and no group or other account can write in the copy. The venv is
   built at its final path, since a venv holds full paths. A good copy is left alone. A copy of an
   older commit stays in place; remove one by hand once no engine runs from it. The setup never
   changes a person's own checkout, such as `~/kev`.
2. **The hashes.** Each file in `kev.weights` is checked in the Hugging Face cache of the account
   that runs the engine, `$HF_HOME/hub` or `~/.cache/huggingface/hub`. Missing files are
   downloaded first, with the copy's Python. A missing file or a wrong SHA-256 refuses the
   engine, and the engine's unit stays as it was.
3. **Offline.** Each model must resolve from the cache with `HF_HUB_OFFLINE=1`, and the engine
   always runs with `HF_HUB_OFFLINE=1` and `TRANSFORMERS_OFFLINE=1`. Once the cache is full, the
   engine never contacts Hugging Face.

The update job's run builds no copy and downloads no model: the run prints the command for a person.
To check a computer's model files by hand, as the account that runs the engine, with no change:

```sh
# in a checkout of borderux/recursica-cluster
node circlechat/kit/kev-engine.mjs check ~/recursica-stack/site.json machine-2
```

The copy holds exactly what `uv.lock` pins for the `serve` extra. A package added by hand, such as
flash-linear-attention, is not in the copy.

The unit the kit writes, on Linux:

```ini
# /etc/systemd/system/kev-engine.service, written by setup-node.sh
[Service]
User=<the account that ran setup-node.sh>
WorkingDirectory=/opt/recursica-kev/<commit>/src
ExecStart=/bin/bash -lc 'set -a; . "/home/<account>/.recursica-node.env"; set +a; KEV_FUSED="0" KEV_CUDA_GRAPHS="0" HF_HOME="/home/<account>/.cache/huggingface" HF_HUB_CACHE="/home/<account>/.cache/huggingface/hub" HF_HUB_OFFLINE="1" TRANSFORMERS_OFFLINE="1" /opt/recursica-kev/<commit>/venv/bin/python -m kev.serve --run jaredpalmer/kev-4b@<40 hex> --port 8009 --host 0.0.0.0'
Restart=on-failure
RestartSec=10
```

On a Mac, the kit writes the same command in a LaunchDaemon, `io.recursica.kev-engine`.

Why each setting is there:

- **`KEV_FUSED=0`.** With flash-linear-attention installed, the fused kernels made extra weight
  copies while loading and ran a 16 GB card out of memory.
- **`KEV_CUDA_GRAPHS=0`.** CUDA graphs are captured per request shape, and the QA decision model's varied request
  sizes piled them up until the server ran out of memory mid-run and hung.
- **`--host 0.0.0.0` and `KEV_API_KEY`.** Containers (an agent's sandbox) often cannot reach the
  host's `localhost`. Under Docker Desktop / WSL, `host.docker.internal:8009` works once the
  engine listens beyond loopback. Listening beyond loopback without a key would expose it to the
  network. Keep the key out of the repository and out of prompts; pass it as `KEV_ENGINE_KEY`.
- **`HF_HUB_OFFLINE=1`.** The engine reads the checked files from the cache, and never asks Hugging
  Face for a newer file.

## Install by hand (a computer outside the cluster)

```sh
curl -LsSf https://astral.sh/uv/install.sh | sh
git clone https://github.com/jaredpalmer/kev kev-engine && cd kev-engine
git checkout --detach <commit>
uv sync --frozen --extra serve
uv run --no-sync --extra serve python -m kev.serve --run jaredpalmer/kev-4b@<revision> --port 8009 --host 127.0.0.1
```

## Check it

```sh
curl -s localhost:8009/v1/systemone -H "authorization: Bearer $KEY" -H 'content-type: application/json' \
  -d '{"state":"I was charged twice.","questions":{"billing":{"type":"noul","instructions":"Is this about billing?"}}}'
```

Expect a `noul` around 0.8. The first call after a start takes a few seconds; repeats are fast.
From a container: `docker run --rm --network=host curlimages/curl ... http://host.docker.internal:8009/...`.
