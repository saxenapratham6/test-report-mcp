import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
GOLDEN = json.loads((pathlib.Path(__file__).parent / "golden.json").read_text())
