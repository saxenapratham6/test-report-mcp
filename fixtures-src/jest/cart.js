const BUG = process.env.BUG === "1";
function lineTotal(priceCents, qty, discountPct = 0) {
  const gross = priceCents * qty;
  if (BUG) return gross - Math.floor((gross * discountPct) / 100) - (discountPct ? 1 : 0);
  return gross - Math.round((gross * discountPct) / 100);
}
function parseQty(raw) {
  const n = Number.parseInt(raw, 10);
  if (Number.isNaN(n)) throw new TypeError(`not a number: ${raw}`);
  return n;
}
module.exports = { lineTotal, parseQty };
