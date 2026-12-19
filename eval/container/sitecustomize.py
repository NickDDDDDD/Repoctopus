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

    def exception_details(error_type, error, trace):
        # Keep only the last user frame, not library paths, source or exception text.
        line = error.lineno if isinstance(error, SyntaxError) else None
        while trace:
            if trace.tb_frame.f_code.co_filename.startswith(("<", "/trial/")):
                line = trace.tb_lineno
            trace = trace.tb_next
        name = error_type.__name__
        allowed = {"AssertionError", "CalledProcessError", "FileNotFoundError",
                   "PermissionError", "KeyError", "ValueError", "TypeError", "IndexError",
                   "SyntaxError", "NameError", "TimeoutExpired", "ModuleNotFoundError",
                   "JSONDecodeError", "RuntimeError", "AttributeError", "OSError"}
        fields = dict(exception=name if name in allowed else "other", line=line)
        if name == "CalledProcessError" and error_type.__module__ == "subprocess":
            fields["childExit"] = error.returncode
            if isinstance(error.cmd, (list, tuple)) and error.cmd:
                tool = os.path.basename(error.cmd[0])
                if tool in {"git", "npm", "node", "repoctopus", "openspec", "python3"}:
                    fields["child"] = tool
        emit(**fields)

    def observe(event, args):
        if event == "sys.excepthook":
            try:
                exception_details(*args[1:])
            except Exception:
                pass  # Diagnostics must not interfere with the interpreter's handler.
            return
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
