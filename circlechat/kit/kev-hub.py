"""A Kev engine's models in the Hugging Face cache, run with the Python of the engine's own copy of
the Kev code (setup-node.sh, kit/kev-engine.sh). HF_HOME and HF_HUB_CACHE name the cache.

  python -I kev-hub.py fill <org/name@commit>...      download each model's missing files
  python -I kev-hub.py offline <org/name@commit>...   with HF_HUB_OFFLINE=1: each model resolves
                                                       from the cache alone, with no download

The patterns are the files Kev's own loader asks for (kev/checkpoint.py). The offline check loads
no model. Exit 0 when every model resolves, 1 otherwise, 2 for a usage problem.
"""
import os
import sys

PATTERNS = ["*.json", "*.safetensors", "*.pt", "*.txt", "*.jinja"]


def main(argv):
    if len(argv) < 2 or argv[0] not in ("fill", "offline"):
        print(__doc__, file=sys.stderr)
        return 2
    offline = argv[0] == "offline"
    if offline and os.environ.get("HF_HUB_OFFLINE") != "1":
        print("kev-hub.py offline needs HF_HUB_OFFLINE=1", file=sys.stderr)
        return 2
    from huggingface_hub import snapshot_download

    status = 0
    for ref in argv[1:]:
        repo, _, revision = ref.partition("@")
        if not repo or len(revision) != 40:
            print(f"{ref}: not org/name@<40-character commit id>", file=sys.stderr)
            return 2
        try:
            folder = snapshot_download(repo, revision=revision, allow_patterns=PATTERNS)
            print(f"{ref}: {'in the cache, offline' if offline else 'downloaded'}: {folder}")
        except Exception as e:  # each failure is one line, and the other models still run
            what = "not complete in the cache" if offline else "the download failed"
            print(f"{ref}: {what}: {type(e).__name__}: {e}")
            status = 1
    return status


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
