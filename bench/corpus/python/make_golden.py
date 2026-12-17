"""Writes tests/golden.json from the correct implementation. Run once, before any bug is injected."""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
sys.path.insert(0, str(pathlib.Path(__file__).parent / "tests"))
from shopkit.catalog import CATALOG  # noqa: E402
from shopkit.pricing import line_total  # noqa: E402
from shopkit.tax import tax_for_line  # noqa: E402

pathlib.Path("tests/golden.json").write_text("{}")
import test_order  # noqa: E402

golden = {
    "line_total": {f"{s}:{q}": line_total(s, q) for s in CATALOG for q in (1, 3, 5, 7, 10, 25)},
    "tax": {f"{r}:{s}:{c}": tax_for_line(r, s, c) for r in ("CA", "NY", "TX", "OR") for s in CATALOG for c in (CATALOG[s].price_cents, 12345)},
    "order_total": {n: test_order.build(n).total() for n in test_order.ORDERS},
    "order_tax": {n: test_order.build(n).tax() for n in test_order.ORDERS},
    "receipt": {n: test_order.build(n).receipt() for n in ("single-tea-CA", "mixed-CA-coupon", "everything-NY")},
}
pathlib.Path("tests/golden.json").write_text(json.dumps(golden, indent=1, ensure_ascii=False))
print(sum(len(v) for v in golden.values()), "golden values")
