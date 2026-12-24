'use strict';
// Projection de dividendes, année par année. Les dividendes de l'année sont comptés sur le nombre moyen d'actions détenues.
function projectDividends({ initial, monthly, price, dividend, divGrowth, priceGrowth, years, tax, reinvest }) {
  const rows = [];
  let shares = initial / price, paid = initial, total = 0, cash = 0;
  const step = Math.pow(1 + priceGrowth / 100, 1 / 12);
  let p = price;
  for (let y = 1; y <= years; y++) {
    let held = 0;
    for (let m = 0; m < 12; m++) {
      shares += monthly / p;
      paid += monthly;
      held += shares;
      p *= step;
    }
    const net = (held / 12) * dividend * Math.pow(1 + divGrowth / 100, y - 1) * (1 - tax / 100);
    total += net;
    if (reinvest) shares += net / p; else cash += net;
    rows.push({ year: y, net, total, paid, shares, value: shares * p + cash });
  }
  return rows;
}
if (typeof module !== 'undefined') module.exports = { projectDividends };
