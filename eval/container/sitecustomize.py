"""Observe Python launches and fixture access attempts without persisting user data."""
import json
import os
import sys

if os.getenv("RP_EVAL_LOG") and not os.getenv("RP_EVAL_RUNTIME"):
    log = os.open(os.environ["RP_EVAL_LOG"], os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o600)
    step = os.getenv("RP_TRIAL_STEP")
    seen = set()

    def emit(**fields):
        os.write(log, (json.dumps(dict(step=step, tool="python", **fields)) + "\n").encode())

    def observe(event, args):
        if event != "open" or not isinstance(args[0], str) or len(seen) >= 32:
            return
        name = os.path.abspath(args[0])
        if name in seen or not name.startswith("/trial/"):
            return
        seen.add(name)
        leaf = os.path.basename(name)
        if leaf in {"repoctopus.yaml", "settings.json", "package.json", "tasks.md", "design.md", "proposal.md", "spec.md"}:
            emit(file=leaf, operation="open-attempt")

    emit()
    sys.addaudithook(observe)
