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
 *
 * Stress-test mode (v3.3, Dec 10, 2026): the Appendix A worksheet's bad
 * case as a second mode — capital, monthly expenses, yield, a price
 * decline and a reward-rate cut, prefilled with the book's worked
 * example ($100,000 at 6%, $15/mo costs → $485 normal net; a 40% price
 * drop plus a halved rate → $135 stressed net, $60,000 remaining,
 * $350/mo of income lost).
 */
export function PayoutCalculator() {
  const [mode, setMode] = useState<"payout" | "stress">("payout");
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

  // Stress-test state (prefilled with the book's Appendix A example).
  const [capital, setCapital] = useState("100000");
  const [expenses, setExpenses] = useState("15");
  const [yieldPct, setYieldPct] = useState("6");
  const [priceDrop, setPriceDrop] = useState("40");
  const [rateCut, setRateCut] = useState("50");
  const capitalNum = parseFloat(capital) || 0;
  const expensesNum = parseFloat(expenses) || 0;
  const grossNormal = (capitalNum * (parseFloat(yieldPct) || 0)) / 100 / 12;
  const netNormal = grossNormal - expensesNum;
  const grossStressed =
    grossNormal *
    (1 - (parseFloat(rateCut) || 0) / 100) *
    (1 - (parseFloat(priceDrop) || 0) / 100);
  const netStressed = grossStressed - expensesNum;
  const remainingCapital = capitalNum * (1 - (parseFloat(priceDrop) || 0) / 100);
  const incomeLost = netNormal - netStressed;
  const incomeLostPct = netNormal > 0 ? (incomeLost / netNormal) * 100 : 0;
  const numField = (
    label: string,
    value: string,
    set: (v: string) => void,
  ) => (
    <label className="field">
      <span>{label}</span>
      <input
        type="number"
        inputMode="decimal"
        min="0"
        step="any"
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
  return (
    <section className="card" aria-label="Payout calculator">
      <h2 className="section-title">Payout calculator</h2>
      <div className="calc-mode-toggle" role="tablist" aria-label="Calculator mode">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "payout"}
          className={mode === "payout" ? "btn btn-small" : "btn btn-small btn-ghost"}
          onClick={() => setMode("payout")}
        >
          Payout
        </button>{" "}
        <button
          type="button"
          role="tab"
          aria-selected={mode === "stress"}
          className={mode === "stress" ? "btn btn-small" : "btn btn-small btn-ghost"}
          onClick={() => setMode("stress")}
        >
          Stress test
        </button>
      </div>
      {mode === "stress" ? (
        <>
          <p>
            The book's bad case, from the Appendix A worksheet: your coin
            count stays the same, but the price falls and the reward rate
            is cut — and your running costs do not fall with the market.
            Prefilled with the book's worked example.
          </p>
          {numField("Capital invested ($)", capital, setCapital)}
          {numField("Monthly running costs ($)", expenses, setExpenses)}
          {numField("Yearly reward rate (%)", yieldPct, setYieldPct)}
          {numField("Price decline (%)", priceDrop, setPriceDrop)}
          {numField("Reward-rate reduction (%)", rateCut, setRateCut)}
          <dl className="calc-results">
            <div className="calc-result">
              <dt>Normal gross payout / month</dt>
              <dd>{fmtUsd(grossNormal)}</dd>
            </div>
            <div className="calc-result">
              <dt>Normal net payout / month (after costs)</dt>
              <dd>{fmtUsd(netNormal)}</dd>
            </div>
            <div className="calc-result">
              <dt>Stressed gross payout / month</dt>
              <dd>{fmtUsd(grossStressed)}</dd>
            </div>
            <div className="calc-result">
              <dt>Stressed net payout / month (after costs)</dt>
              <dd>{fmtUsd(netStressed)}</dd>
            </div>
            <div className="calc-result">
              <dt>Capital remaining after the price drop</dt>
              <dd>{fmtUsd(remainingCapital)}</dd>
            </div>
            <div className="calc-result">
              <dt>Monthly income lost</dt>
              <dd>
                {fmtUsd(incomeLost)}
                {netNormal > 0
                  ? ` (${incomeLostPct.toLocaleString("en-US", { maximumFractionDigits: 0 })}% of your normal net)`
                  : ""}
              </dd>
            </div>
          </dl>
          <p className="fine-print">
            The rate cut and the price cut multiply each other — that is
            why the income falls further than the price does. Estimate
            only. Not financial advice.
          </p>
        </>
      ) : (
        <>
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
        </>
      )}
    </section>
  );
}
