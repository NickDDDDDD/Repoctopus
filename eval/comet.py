"""Optional, offline reference scoring using the installed Comet 0.5.9 distribution."""
import hashlib
import json
import math
from pathlib import Path
import sys

# Load the reviewed copy only. No Python dependencies or code from input experiments.
module = Path(sys.argv[1]) / "eval/scaffold/python/pass_at_k.py"
source = module.read_bytes()
if hashlib.sha256(source).hexdigest() != "f345dc9953e0b26b6f4af0ba6bbe96529def3e9eb655a2cf24d3e51209920100":
    raise SystemExit("Expected reviewed Comet 0.5.9 scoring implementation")
reference = {}
exec(compile(source, str(module), "exec"), reference)
at, power = reference["pass_at_k"], reference["pass_pow_k"]
for file in sys.argv[2:]:
    data = json.loads(Path(file).read_text(encoding="utf-8"))
    for row in data["rows"]:
        group = [s for s in data["samples"] if s["id"] == row["id"]]
        n, c = len(group), sum(s["passed"] for s in group)
        if n != data["plan"]["count"] or n != row["n"] or c != row["passed"]:
            raise SystemExit("Inconsistent sample count")
        if not math.isclose(at(n, c, n), row["passAtK"]) or power(n, c, n) != row["passAll"]:
            raise SystemExit("Comet reference scoring mismatch")
        print(json.dumps(dict(case=row["id"], passed=c, total=n, passAtK=at(n,c,n), passAll=power(n,c,n))))
if len(sys.argv) == 2:
    print(json.dumps([[n,c,k,at(n,c,k),power(n,c,k)] for n in range(1,21) for c in range(n+1) for k in range(1,n+1)]))
