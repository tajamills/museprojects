import { useState } from "react";

/**
 * The node book's payout calculator: the reader puts in their coins, a
 * price (today's, or a target they're watching for), and a yearly reward
 * rate, and sees the monthly/yearly payout math from the book — live, as
 * they type. Prefilled with the book's own Algorand example (10,000 ALGO
 * at about $0.096, 5%) so the output is alive on first paint.
 *
 * Purchase bonus (Dec 10, 2026): this renders ONLY inside the node book's
 * reader, and only for a signed-in owner — the reader gates it on the
 * same entitlement that unlocks the paid chapters. The public book page
 * carries a bonus teaser card instead.
 */
export function PayoutCalculator() {
  const [coins, setCoins] = useState("10000");
  const [price, setPrice] = useState("0.096");
  const [rate, setRate] = useState("5");
  const coinsNum = parseFloat(coins) || 0;
  const priceNum = parseFloat(price) || 0;
  const rateNum = parseFloat(rate) || 0;
  const coinsPerYear = (coinsNum * rateNum) / 100;
  const coinsPerMonth = coinsPerYear / 12;
  const monthlyUsd = coinsPerMonth * priceNum;
  const yearlyUsd = coinsPerYear * priceNum;
  const fmtCoins = (n: number) =>
    n.toLocaleString("en-US", { maximumFractionDigits: 4 });
  const fmtUsd = (n: number) =>
    n.toLocaleString("en-US", { style: "currency", currency: "USD" });
  return (
    <section className="card" aria-label="Payout calculator">
      <h2 className="section-title">Payout calculator</h2>
      <p>
        Run the book's math yourself. Put in how many coins you hold, a
        price — today's, or the one you're watching for — and a yearly
        reward rate, and see what the payout looks like.
      </p>
      <label className="field">
        <span>Coins you hold</span>
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          value={coins}
          onChange={(e) => setCoins(e.target.value)}
        />
      </label>
      <label className="field">
        <span>Coin price ($) — today's price, or a target price</span>
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
      </label>
      <label className="field">
        <span>Yearly reward rate (%)</span>
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          value={rate}
          onChange={(e) => setRate(e.target.value)}
        />
      </label>
      <p className="fine-print">
        Examples only: Algorand staking has paid around 4–6%, Avalanche
        around 7–8% — rates change, so check the current rate.
      </p>
      <dl className="calc-results">
        <div className="calc-result">
          <dt>Coins earned per month</dt>
          <dd>{fmtCoins(coinsPerMonth)}</dd>
        </div>
        <div className="calc-result">
          <dt>Monthly payout at that price</dt>
          <dd>{fmtUsd(monthlyUsd)}</dd>
        </div>
        <div className="calc-result">
          <dt>Yearly payout at that price</dt>
          <dd>{fmtUsd(yearlyUsd)}</dd>
        </div>
      </dl>
      <p className="fine-print">
        Estimate only. Reward rates change and coin prices move. Not
        financial advice.
      </p>
    </section>
  );
}
