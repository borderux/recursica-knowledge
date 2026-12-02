"""Start LiteLLM with the stack's cloud keys, read from the gateway's secrets file.

kit/render.mjs writes litellm.yaml with a placeholder for each key, such as
"file:MODEL_KEY_DEFAULT", or "file:MODEL_KEY_X#1" for the first part of a two-part key
("<part 1>:<part 2>"). This script fills each placeholder from the secrets file, writes the
filled config to a private file inside the container, and starts LiteLLM with that file. No key is
ever in an environment variable or on a command line, so `docker inspect` shows none.

LiteLLM refuses to start without a master key. The router (router.mjs) is the only client, and
the master key comes from a file that only the router and LiteLLM read.

LiteLLM's Ollama chat transform keeps Ollama's token counts and drops Ollama's own timings. Before
LiteLLM starts, keep_ollama_timings() wraps that transform, so a cluster model's reply carries
prompt_eval_duration, eval_duration and load_duration (nanoseconds) in its usage. LiteLLM then runs
in this process, so the wrap holds. When LiteLLM's code differs from what the wrap expects, the
script writes one line to stderr and starts LiteLLM as before, and replies carry no timings.

    python start-litellm.py <config> <secrets file> <master key file> [litellm arguments...]
"""
import functools
import inspect
import json
import os
import sys
import tempfile

# Ollama's timings in its /api/chat reply, in nanoseconds: reading the prompt, writing the reply, and
# loading the model.
OLLAMA_TIMINGS = ("prompt_eval_duration", "eval_duration", "load_duration")


def read_secrets(path):
    out = {}
    try:
        with open(path, encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip()
    except FileNotFoundError:
        pass
    return out


def fill(value, secrets, missing):
    if isinstance(value, dict):
        return {k: fill(v, secrets, missing) for k, v in value.items()}
    if isinstance(value, list):
        return [fill(v, secrets, missing) for v in value]
    if isinstance(value, str) and value.startswith("file:"):
        name, _, part = value[5:].partition("#")
        secret = secrets.get(name, "")
        if part:
            pieces = secret.split(":", 1)
            secret = pieces[int(part) - 1] if len(pieces) == 2 else ""
        if not secret:
            missing.add(name)
        return secret
    return value


def copy_timings(body, response):
    """Copy Ollama's timings from its reply body onto the response's usage. Nothing else changes."""
    usage = getattr(response, "usage", None)
    if usage is None or not isinstance(body, dict):
        return
    for name in OLLAMA_TIMINGS:
        value = body.get(name)
        if isinstance(value, int) and not isinstance(value, bool) and value >= 0:
            setattr(usage, name, value)


def keep_ollama_timings():
    """Wrap LiteLLM's Ollama chat transform so the response's usage keeps Ollama's timings.

    Returns True when the wrap is in place. Any error leaves LiteLLM as it is: at start, one line to
    stderr; on a reply, the reply as LiteLLM made it, and one line to stderr the first time.
    """
    try:
        from litellm.llms.ollama.chat.transformation import OllamaChatConfig

        original = OllamaChatConfig.transform_response
        signature = inspect.signature(original)
        if "raw_response" not in signature.parameters:
            raise TypeError("transform_response has no raw_response")
    except Exception as e:
        print(f"start-litellm: replies carry no Ollama timings: {type(e).__name__}: {e}", file=sys.stderr)
        return False
    failed = []

    @functools.wraps(original)
    def transform_response(self, *args, **kwargs):
        response = original(self, *args, **kwargs)
        try:
            raw = signature.bind(self, *args, **kwargs).arguments["raw_response"]
            copy_timings(raw.json(), response)
        except Exception as e:
            if not failed:
                failed.append(e)
                print(f"start-litellm: a reply's Ollama timings were not kept: {type(e).__name__}: {e}", file=sys.stderr)
        return response

    OllamaChatConfig.transform_response = transform_response
    return True


def run_litellm(args):
    """Run LiteLLM's own `litellm` command in this process, or exec it when that can't be found."""
    try:
        from importlib.metadata import entry_points

        (command,) = entry_points(group="console_scripts", name="litellm")
        run = command.load()
    except Exception as e:
        print(f"start-litellm: replies carry no Ollama timings: no litellm command to load: {e}", file=sys.stderr)
        os.execvp("litellm", ["litellm", *args])
    sys.argv = ["litellm", *args]
    sys.exit(run())


def main():
    config_path, secrets_path, master_path, rest = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:]
    with open(config_path, encoding="utf-8") as f:
        config = json.load(f)
    missing = set()
    secrets = read_secrets(secrets_path)
    models = []
    for m in config.get("model_list", []):
        gaps = set()
        filled = fill(m, secrets, gaps)
        missing |= gaps
        # A key whose secret is missing is left out, so the rest of the gateway still starts.
        if not gaps:
            models.append(filled)
    config["model_list"] = models
    with open(master_path, encoding="utf-8") as f:
        config.setdefault("general_settings", {})["master_key"] = f.read().strip()
    for name in sorted(missing):
        print(f"start-litellm: no {name} in the secrets file; the key that uses it is off", file=sys.stderr)
    fd, path = tempfile.mkstemp(prefix="litellm-", suffix=".yaml")
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(config, f)
    os.chmod(path, 0o600)
    args = ["--config", path, *rest]
    if keep_ollama_timings():
        run_litellm(args)
    os.execvp("litellm", ["litellm", *args])


if __name__ == "__main__":
    main()
