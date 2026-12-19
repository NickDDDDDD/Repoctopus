"""Login-only container sidecar. Raw Trace2 events never leave this process."""
import json
import os
import re
import socketserver
import subprocess
import sys
import threading

events = []
socket_path = "/tmp/eval-git.sock"
log = "/tmp/eval-processes"
limit = 128


class Git(socketserver.StreamRequestHandler):
    def handle(self):
        self.request.settimeout(2)
        row = {"tool": "git"}
        for line in self.rfile:
            try:
                event = json.loads(line)
            except ValueError:
                continue
            kind = event.get("event")
            if kind == "start":
                parent = re.match(r"step-(\d+)/", event.get("sid", ""))
                if parent:
                    row["step"] = parent.group(1)
                    if "/" in event["sid"][parent.end():]:
                        row["origin"] = "internal"
                args = event["argv"][1:]
                while args[:1] == ["-C"] and len(args) > 1:
                    row["directory"] = args[1] if re.fullmatch(r"(?:/trial/|\.\./|\./)?(?:workspace|web-front|backend)|\.", args[1]) else None
                    args = args[2:]
                if args and args[0] in {"status", "show", "rev-parse", "commit", "add", "diff", "log", "push", "ls-files", "branch", "config", "switch", "remote", "fetch", "merge-base", "checkout", "maintenance", "gc"}:
                    row["operation"] = args[0]
                    if args[0] == "rev-parse" and args[-1] in ("HEAD", "main", "origin/main"):
                        row["purpose"] = args[-1]
                    elif args[0] == "diff":
                        row["purpose"] = "names" if "--name-only" in args else "diff"
            elif kind == "def_param" and event.get("param") == "RP_TRIAL_STEP":
                row["step"] = event.get("value")
            elif kind == "def_param" and row.get("origin") != "internal":
                if event.get("param") == "npm_lifecycle_event" and event.get("value"):
                    row["origin"] = "project"
            elif kind == "def_repo":
                worktree = event.get("worktree", "")
                if re.fullmatch(r"/trial/(workspace|web-front|backend)", worktree):
                    row["target"] = worktree
            elif kind == "error" and "No such file or directory" in event.get("msg", ""):
                row["error"] = "ENOENT"
            elif kind == "exit":
                row["exit"] = event.get("code")
                row["ms"] = round(event.get("t_abs", 0) * 1000)
        if len(row) > 1 and len(events) <= limit:
            events.append(row)


with socketserver.ThreadingUnixStreamServer(socket_path, Git) as server:
    worker = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01})
    worker.start()
    try:
        env = dict(os.environ, GIT_TRACE2_EVENT="af_unix:stream:" + socket_path,
                   GIT_TRACE2_ENV_VARS="RP_TRIAL_STEP,npm_lifecycle_event", RP_EVAL_LOG=log,
                   PYTHONPATH="/opt/eval/container", PYTHONDONTWRITEBYTECODE="1")
        status = subprocess.call(["bash", "-s"], env=env)
    finally:
        server.shutdown()
        worker.join()

if os.path.isfile(log):
    with open(log) as records:
        for line in records:
            if len(events) > limit:
                break
            try:
                events.append(json.loads(line))
            except ValueError:
                continue

sys.stderr.write("\x1e" + os.environ["RP_TRIAL_SHELL_ID"] + "\tprocesses\t" +
                 json.dumps(events, separators=(",", ":")) + "\x1f")
sys.exit(status)
