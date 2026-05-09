import { useState, useMemo } from "react";
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Cell, ReferenceLine, Legend
} from "recharts";

// ─── Data ────────────────────────────────────────────────────────────────────
// Sources: PortfoliosLab, Morningstar, WyzeInvestors, MDJ (May 2026)
// totalReturn = total CAGR incl. dividends reinvested (before tax)
// divYield5Y  = avg dividend yield over ~5 years (income component only)
// annualVol   = annualised daily volatility (monthly vol × √12 approx)
// maxDrawdown = worst peak-to-trough since inception
const ETFS = [
  {
    ticker: "VDY",
    name: "Vanguard FTSE Cdn High Div Yield",
    color: "#34d399",
    mer: 0.22,
    divYield5Y: 3.8,
    totalReturn5Y: 17.31,
    totalReturn10Y: 13.89,
    annualVol: 14.5,   // annualised (~daily vol × √252)
    maxDrawdown: -39.2,
    inception: 2012,
    note: "Largest ($7B). >55% financials. Market-cap weighted."
  },
  {
    ticker: "XDIV",
    name: "iShares MSCI Cdn Quality Dividend",
    color: "#3b82f6",
    mer: 0.11,
    divYield5Y: 4.1,
    totalReturn5Y: 16.44,
    totalReturn10Y: null,
    annualVol: 15.8,
    maxDrawdown: -41.3,
    inception: 2017,
    note: "Quality screen. Lowest MER. Only 8 yrs history."
  },
  {
    ticker: "XEI",
    name: "iShares S&P/TSX Composite High Div",
    color: "#fbbf24",
    mer: 0.22,
    divYield5Y: 4.5,
    totalReturn5Y: 10.5,
    totalReturn10Y: 11.97,
    annualVol: 14.8,
    maxDrawdown: -45.5,
    inception: 2011,
    note: "Highest yield. ~30% energy. Wider sector spread."
  },
  {
    ticker: "ZDV",
    name: "BMO Canadian Dividend ETF",
    color: "#f87171",
    mer: 0.39,
    divYield5Y: 4.3,
    totalReturn5Y: 9.5,
    totalReturn10Y: 10.8,
    annualVol: 14.2,
    maxDrawdown: -40.0,
    inception: 2011,
    note: "~50 holdings. Higher MER drags returns."
  },
  {
    ticker: "CDZ",
    name: "iShares S&P/TSX Div Aristocrats",
    color: "#c084fc",
    mer: 0.67,
    divYield5Y: 3.5,
    totalReturn5Y: 10.32,
    totalReturn10Y: 9.8,
    annualVol: 13.5,
    maxDrawdown: -38.0,
    inception: 2006,
    note: "5+ yr div growth required. Highest MER (0.67%)."
  },
];

const RISK_FREE = 4.0; // approx Canadian 1-yr GIC / T-bill rate 2026

// ─── Helpers ─────────────────────────────────────────────────────────────────
function afterTaxTotalReturn(grossReturn, taxRate) {
  // Approximate: ~40% of total return is dividends (taxed at cdn eligible rate ~tax-13%)
  // ~60% is capital gains (taxed at 50% inclusion × marginal rate, deferred until sale)
  const divPortion = 0.40;
  const cgPortion  = 0.60;
  const divTaxRate = Math.max(0, taxRate - 13) / 100;
  const cgTaxRate  = (taxRate / 100) * 0.5 * 0.5; // 50% inclusion, assume realised every few years → discount by 0.5
  const afterTaxReturn =
    grossReturn * divPortion * (1 - divTaxRate) +
    grossReturn * cgPortion  * (1 - cgTaxRate);
  return afterTaxReturn;
}

function helocAfterTaxCost(helocRate, taxRate) {
  return helocRate * (1 - taxRate / 100);
}

function netSMReturn(etf, helocRate, taxRate, useTotal) {
  const gross = useTotal
    ? (etf.totalReturn10Y ?? etf.totalReturn5Y)
    : etf.divYield5Y;
  if (useTotal) {
    return afterTaxTotalReturn(gross, taxRate) - helocAfterTaxCost(helocRate, taxRate);
  } else {
    const divTax = Math.max(0, taxRate - 13) / 100;
    return gross * (1 - divTax) - helocAfterTaxCost(helocRate, taxRate);
  }
}

function sharpeRatio(netReturn, vol) {
  return (netReturn - RISK_FREE) / vol;
}

// Compound $invested over N years, reinvesting tax refund
function projectPortfolio(invested, helocRate, taxRate, grossCagr, years) {
  const series = [];
  let portfolio = invested;
  let totalHELOC = invested; // HELOC balance tracks invested
  const annualInterest = () => totalHELOC * helocRate / 100;
  const taxRefund = () => annualInterest() * taxRate / 100;

  for (let y = 0; y <= years; y++) {
    const interest = annualInterest();
    const refund   = taxRefund();
    const newBorrow = refund; // SM: reinvest refund by borrowing more
    series.push({
      year: y,
      portfolio: Math.round(portfolio),
      heloc: Math.round(totalHELOC),
      equity: Math.round(portfolio - totalHELOC),
    });
    // Grow portfolio
    portfolio   = portfolio * (1 + grossCagr / 100) + newBorrow;
    totalHELOC += newBorrow;
  }
  return series;
}

// ─── Tooltip ─────────────────────────────────────────────────────────────────
const BarTip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  const v = payload[0].value;
  return (
    <div style={{ background: "#0d1f35", border: "1px solid #1e3a52", borderRadius: 8, padding: "10px 14px", fontSize: 12 }}>
      <p style={{ margin: "0 0 4px", color: "#94a3b8" }}>{label}</p>
      <p style={{ margin: 0, fontWeight: 700, color: v >= 0 ? "#34d399" : "#f87171" }}>
        {v >= 0 ? "+" : ""}{typeof v === "number" ? v.toFixed(2) : v}
      </p>
    </div>
  );
};

const LineTip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: "#0d1f35", border: "1px solid #1e3a52", borderRadius: 8, padding: "10px 14px", fontSize: 12 }}>
      <p style={{ margin: "0 0 6px", color: "#94a3b8" }}>Year {label}</p>
      {payload.map(p => (
        <p key={p.name} style={{ margin: "2px 0", color: p.color }}>
          {p.name}: ${p.value?.toLocaleString()}
        </p>
      ))}
    </div>
  );
};

// ─── Main ─────────────────────────────────────────────────────────────────────
export default function App() {
  const [taxRate,   setTaxRate]   = useState(43);
  const [helocRate, setHelocRate] = useState(6);
  const [invested,  setInvested]  = useState(100000);
  const [years,     setYears]     = useState(20);
  const [activeETF, setActiveETF] = useState("VDY");
  const [tab,       setTab]       = useState("overview"); // overview | projection | risk

  const etf = ETFS.find(e => e.ticker === activeETF);

  // Net SM returns (total return basis)
  const tableData = useMemo(() =>
    ETFS.map(e => {
      const gross = e.totalReturn10Y ?? e.totalReturn5Y;
      const netAfterTax = afterTaxTotalReturn(gross, taxRate);
      const costOfDebt  = helocAfterTaxCost(helocRate, taxRate);
      const netSM       = netAfterTax - costOfDebt;
      const sh          = sharpeRatio(netSM, e.annualVol);
      const annualDollars = netSM / 100 * invested;
      return { ...e, gross, netAfterTax, costOfDebt, netSM, sh, annualDollars };
    }),
  [taxRate, helocRate, invested]);

  // Projection for selected ETF
  const projData = useMemo(() =>
    projectPortfolio(invested, helocRate, taxRate, etf.totalReturn10Y ?? etf.totalReturn5Y, years),
  [invested, helocRate, taxRate, etf, years]);

  // Worst-case: assume 50% drawdown scenario
  const worstCase = useMemo(() => {
    const portfolioAtDrawdown = invested * (1 + (etf.maxDrawdown / 100));
    const helocDebt = invested;
    return { portfolioAtDrawdown, helocDebt, equity: portfolioAtDrawdown - helocDebt };
  }, [invested, etf]);

  const costOfDebt = helocAfterTaxCost(helocRate, taxRate).toFixed(2);

  const S = { // styles
    card: { background: "#0d1f35", border: "1px solid #1e3a52", borderRadius: 10, padding: "16px 20px" },
    label: { fontSize: 10, color: "#94a3b8", letterSpacing: 2, textTransform: "uppercase", display: "block", marginBottom: 6 },
    h2: { margin: "0 0 14px", fontSize: 12, color: "#94a3b8", letterSpacing: 2, textTransform: "uppercase", fontWeight: 500 },
  };

  return (
    <div style={{ minHeight: "100vh", background: "#080e16", color: "#e2e8f0", fontFamily: "'Courier New', monospace" }}>

      {/* Header */}
      <div style={{ borderBottom: "1px solid #1e3a52", padding: "22px 28px 18px", background: "linear-gradient(135deg,#0a1628,#0d1f35)" }}>
        <div style={{ fontSize: 10, color: "#3b82f6", letterSpacing: 3, textTransform: "uppercase", marginBottom: 4 }}>Smith Manoeuvre — Full Return Analysis</div>
        <h1 style={{ margin: "0 0 4px", fontSize: 22, fontWeight: 700, color: "#f8fafc" }}>Total Return + Risk-Adjusted View</h1>
        <p style={{ margin: 0, fontSize: 11, color: "#94a3b8" }}>
          Includes price appreciation + dividends · After-tax cost of HELOC · Sharpe ratio per ETF · 20-year compound projection
        </p>
      </div>

      <div style={{ padding: "20px 28px", maxWidth: 980, margin: "0 auto" }}>

        {/* Controls */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12, marginBottom: 20 }}>
          {[
            { label: "Marginal Tax", val: taxRate,   set: setTaxRate,   min: 20, max: 55,     step: 1,    fmt: v => `${v}%`,      color: "#3b82f6" },
            { label: "HELOC Rate",   val: helocRate, set: setHelocRate, min: 3,  max: 10,     step: 0.25, fmt: v => `${v}%`,      color: "#f87171" },
            { label: "HELOC / Portfolio", val: invested,  set: setInvested, min: 10000, max: 500000, step: 10000, fmt: v => `$${(v/1000).toFixed(0)}k`, color: "#34d399" },
            { label: "Projection Years",  val: years,     set: setYears,    min: 5,     max: 30,     step: 1,     fmt: v => `${v} yrs`,   color: "#fbbf24" },
          ].map(c => (
            <div key={c.label} style={S.card}>
              <span style={S.label}>{c.label}</span>
              <div style={{ fontSize: 20, fontWeight: 700, color: c.color, marginBottom: 8 }}>{c.fmt(c.val)}</div>
              <input type="range" min={c.min} max={c.max} step={c.step} value={c.val}
                onChange={e => c.set(+e.target.value)}
                style={{ width: "100%", accentColor: c.color, cursor: "pointer" }} />
            </div>
          ))}
        </div>

        {/* Key fact bar */}
        <div style={{ ...S.card, marginBottom: 20, display: "flex", gap: 28, flexWrap: "wrap", alignItems: "center" }}>
          {[
            { label: "After-tax HELOC cost", val: `${costOfDebt}% / yr`, color: "#f87171" },
            { label: "Risk-free rate (GIC)", val: `${RISK_FREE}%`,        color: "#94a3b8" },
            { label: "Sharpe > 0 means",     val: "SM adds risk-adj value", color: "#34d399" },
            { label: "Capital gains tax",    val: "50% inclusion × ½ marg (deferred)", color: "#94a3b8" },
          ].map(f => (
            <div key={f.label}>
              <div style={{ fontSize: 10, color: "#94a3b8", letterSpacing: 1, textTransform: "uppercase" }}>{f.label}</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: f.color }}>{f.val}</div>
            </div>
          ))}
        </div>

        {/* Tabs */}
        <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
          {[["overview","Overview"], ["projection","Projection"], ["risk","Risk / Drawdown"]].map(([k,v]) => (
            <button key={k} onClick={() => setTab(k)} style={{
              padding: "7px 16px", borderRadius: 6, fontSize: 12, cursor: "pointer",
              background: tab === k ? "#2d5a7a" : "transparent",
              border: `1px solid ${tab === k ? "#3b82f6" : "#2d5a7a"}`,
              color: tab === k ? "#93c5fd" : "#94a3b8"
            }}>{v}</button>
          ))}
        </div>

        {/* ── TAB: OVERVIEW ── */}
        {tab === "overview" && (
          <>
            <div style={{ ...S.card, marginBottom: 16 }}>
              <h2 style={S.h2}>Net SM Return per ETF (Total Return Basis) — annualised after-tax</h2>
              <ResponsiveContainer width="100%" height={190}>
                <BarChart data={tableData.map(e => ({ ticker: e.ticker, net: +e.netSM.toFixed(2), color: e.color }))}
                  margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#2d5a7a" />
                  <XAxis dataKey="ticker" tick={{ fill: "#94a3b8", fontSize: 12 }} stroke="#2d5a7a" />
                  <YAxis tickFormatter={v => `${v.toFixed(0)}%`} tick={{ fill: "#94a3b8", fontSize: 11 }} stroke="#2d5a7a" />
                  <Tooltip content={<BarTip />} />
                  <ReferenceLine y={0} stroke="#fbbf24" strokeDasharray="4 4" />
                  <Bar dataKey="net" radius={[4,4,0,0]}>
                    {tableData.map((e,i) => <Cell key={i} fill={e.netSM >= 0 ? e.color : "#f87171"} opacity={0.85} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Table */}
            <div style={{ ...S.card, overflow: "auto" }}>
              <h2 style={S.h2}>Detailed Breakdown</h2>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #1e3a52" }}>
                    {["ETF","Gross CAGR (10Y)","After-tax Return","HELOC Cost","Net SM Return","$/yr","Sharpe*","Max Drawdown","Notes"].map(h => (
                      <th key={h} style={{ padding: "7px 12px", textAlign: "left", color: "#94a3b8", fontWeight: 500, fontSize: 10, letterSpacing: 1, whiteSpace: "nowrap" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tableData.map((e,i) => (
                    <tr key={e.ticker} style={{ borderBottom: "1px solid #0f1923", background: i%2===0 ? "#080e16" : "transparent" }}>
                      <td style={{ padding: "9px 12px" }}>
                        <span style={{ fontWeight: 700, color: e.color }}>{e.ticker}</span>
                        {!e.totalReturn10Y && <span style={{ fontSize: 9, color: "#94a3b8", marginLeft: 4 }}>5Y</span>}
                      </td>
                      <td style={{ padding: "9px 12px", color: "#e2e8f0" }}>{e.gross.toFixed(1)}%</td>
                      <td style={{ padding: "9px 12px", color: "#94a3b8" }}>{e.netAfterTax.toFixed(2)}%</td>
                      <td style={{ padding: "9px 12px", color: "#f87171" }}>{e.costOfDebt.toFixed(2)}%</td>
                      <td style={{ padding: "9px 12px", fontWeight: 700, color: e.netSM >= 0 ? "#34d399" : "#f87171" }}>
                        {e.netSM >= 0 ? "+" : ""}{e.netSM.toFixed(2)}%
                      </td>
                      <td style={{ padding: "9px 12px", fontWeight: 700, color: e.netSM >= 0 ? "#34d399" : "#f87171" }}>
                        {e.netSM >= 0 ? "+" : ""}${Math.round(e.annualDollars).toLocaleString()}
                      </td>
                      <td style={{ padding: "9px 12px", color: e.sh > 0.5 ? "#34d399" : e.sh > 0 ? "#fbbf24" : "#f87171" }}>
                        {e.sh.toFixed(2)}
                      </td>
                      <td style={{ padding: "9px 12px", color: "#f87171" }}>{e.maxDrawdown.toFixed(1)}%</td>
                      <td style={{ padding: "9px 12px", color: "#94a3b8", fontSize: 10, maxWidth: 160 }}>{e.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p style={{ margin: "10px 0 0", fontSize: 10, color: "#94a3b8" }}>
                * Sharpe = (Net SM Return − {RISK_FREE}% risk-free) ÷ ETF annual volatility.
                After-tax return approximation: 40% dividend portion at (marginal−13%), 60% capital gains at 25% inclusion effective rate (deferred).
                Gross CAGR from PortfoliosLab/Morningstar (total return incl. dividends reinvested). Not financial advice.
              </p>
            </div>
          </>
        )}

        {/* ── TAB: PROJECTION ── */}
        {tab === "projection" && (
          <>
            {/* ETF selector */}
            <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
              {ETFS.map(e => (
                <button key={e.ticker} onClick={() => setActiveETF(e.ticker)} style={{
                  padding: "6px 14px", borderRadius: 6, fontSize: 12, cursor: "pointer",
                  background: activeETF === e.ticker ? "#2d5a7a" : "transparent",
                  border: `1px solid ${activeETF === e.ticker ? e.color : "#2d5a7a"}`,
                  color: activeETF === e.ticker ? e.color : "#94a3b8"
                }}>{e.ticker}</button>
              ))}
            </div>

            <div style={{ ...S.card, marginBottom: 16 }}>
              <h2 style={S.h2}>{etf.ticker} — {years}-Year SM Projection (${(invested/1000).toFixed(0)}k initial HELOC)</h2>
              <p style={{ margin: "0 0 16px", fontSize: 11, color: "#94a3b8" }}>
                Assumes HELOC interest tax refund is reinvested annually as additional borrowing. Gross CAGR: {(etf.totalReturn10Y ?? etf.totalReturn5Y).toFixed(1)}% ({etf.totalReturn10Y ? "10Y" : "5Y"} historical).
              </p>
              <ResponsiveContainer width="100%" height={260}>
                <LineChart data={projData} margin={{ top: 5, right: 10, left: 10, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#2d5a7a" />
                  <XAxis dataKey="year" tick={{ fill: "#94a3b8", fontSize: 11 }} stroke="#2d5a7a" label={{ value: "Year", position: "insideBottom", offset: -2, fill: "#94a3b8", fontSize: 11 }} />
                  <YAxis tickFormatter={v => `$${(v/1000).toFixed(0)}k`} tick={{ fill: "#94a3b8", fontSize: 11 }} stroke="#2d5a7a" />
                  <Tooltip content={<LineTip />} />
                  <Legend wrapperStyle={{ fontSize: 11, color: "#94a3b8", paddingTop: 8 }} />
                  <Line type="monotone" dataKey="portfolio" name="Portfolio Value" stroke={etf.color} strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="heloc"     name="HELOC Debt"     stroke="#f87171" strokeWidth={2} dot={false} strokeDasharray="5 5" />
                  <Line type="monotone" dataKey="equity"    name="Net Equity"     stroke="#34d399" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>

            {/* Final year summary */}
            {(() => {
              const final = projData[projData.length - 1];
              const totalInterestPaid = projData.slice(1).reduce((sum, _, i) => sum + projData[i].heloc * helocRate / 100, 0);
              const totalRefunds = totalInterestPaid * taxRate / 100;
              return (
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 12 }}>
                  {[
                    { label: `Portfolio at Yr ${years}`, val: `$${(final.portfolio/1000).toFixed(0)}k`, color: etf.color },
                    { label: `HELOC Debt at Yr ${years}`, val: `$${(final.heloc/1000).toFixed(0)}k`, color: "#f87171" },
                    { label: `Net Equity at Yr ${years}`, val: `$${(final.equity/1000).toFixed(0)}k`, color: "#34d399" },
                    { label: "Est. Total Tax Refunds", val: `$${Math.round(totalRefunds).toLocaleString()}`, color: "#fbbf24" },
                  ].map(s => (
                    <div key={s.label} style={S.card}>
                      <span style={S.label}>{s.label}</span>
                      <div style={{ fontSize: 20, fontWeight: 700, color: s.color }}>{s.val}</div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </>
        )}

        {/* ── TAB: RISK ── */}
        {tab === "risk" && (
          <>
            {/* ETF selector */}
            <div style={{ display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap" }}>
              {ETFS.map(e => (
                <button key={e.ticker} onClick={() => setActiveETF(e.ticker)} style={{
                  padding: "6px 14px", borderRadius: 6, fontSize: 12, cursor: "pointer",
                  background: activeETF === e.ticker ? "#2d5a7a" : "transparent",
                  border: `1px solid ${activeETF === e.ticker ? e.color : "#2d5a7a"}`,
                  color: activeETF === e.ticker ? e.color : "#94a3b8"
                }}>{e.ticker}</button>
              ))}
            </div>

            {/* Sharpe chart */}
            <div style={{ ...S.card, marginBottom: 16 }}>
              <h2 style={S.h2}>Sharpe Ratio — Return per Unit of Risk</h2>
              <p style={{ margin: "0 0 14px", fontSize: 11, color: "#94a3b8" }}>Higher = better reward per unit of volatility. Above 0 = SM beats holding cash. Above 1 = strong.</p>
              <ResponsiveContainer width="100%" height={180}>
                <BarChart data={tableData.map(e => ({ ticker: e.ticker, sharpe: +e.sh.toFixed(2), color: e.color }))}
                  margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#2d5a7a" />
                  <XAxis dataKey="ticker" tick={{ fill: "#94a3b8", fontSize: 12 }} stroke="#2d5a7a" />
                  <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} stroke="#2d5a7a" />
                  <Tooltip content={<BarTip />} />
                  <ReferenceLine y={0} stroke="#fbbf24" strokeDasharray="4 4" label={{ value: "break-even", fill: "#94a3b8", fontSize: 10 }} />
                  <ReferenceLine y={1} stroke="#34d39966" strokeDasharray="4 4" label={{ value: "strong (1.0)", fill: "#34d39966", fontSize: 10 }} />
                  <Bar dataKey="sharpe" radius={[4,4,0,0]}>
                    {tableData.map((e,i) => <Cell key={i} fill={e.sh > 1 ? "#34d399" : e.sh > 0 ? e.color : "#f87171"} opacity={0.85} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Drawdown scenario */}
            <div style={{ ...S.card, marginBottom: 16 }}>
              <h2 style={S.h2}>{etf.ticker} — Worst Historical Drawdown Scenario</h2>
              <p style={{ margin: "0 0 12px", fontSize: 11, color: "#94a3b8" }}>
                If you had invested ${invested.toLocaleString()} via the SM and the ETF hit its worst-ever drawdown of {etf.maxDrawdown.toFixed(1)}%:
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 12 }}>
                {[
                  { label: "Portfolio value (at trough)", val: `$${Math.round(worstCase.portfolioAtDrawdown).toLocaleString()}`, color: "#f87171", sub: `Down ${Math.abs(etf.maxDrawdown).toFixed(1)}% from peak` },
                  { label: "HELOC debt (unchanged)", val: `$${invested.toLocaleString()}`, color: "#fbbf24", sub: "You still owe this in full" },
                  { label: "Net equity at trough", val: `$${Math.round(worstCase.equity).toLocaleString()}`, color: worstCase.equity >= 0 ? "#94a3b8" : "#f87171", sub: worstCase.equity < 0 ? "⚠ Underwater — more debt than assets" : "Positive but paper loss" },
                ].map(s => (
                  <div key={s.label} style={{ ...S.card, background: "#080e16" }}>
                    <span style={S.label}>{s.label}</span>
                    <div style={{ fontSize: 20, fontWeight: 700, color: s.color, marginBottom: 4 }}>{s.val}</div>
                    <div style={{ fontSize: 10, color: "#94a3b8" }}>{s.sub}</div>
                  </div>
                ))}
              </div>
              <div style={{ marginTop: 14, padding: "10px 14px", background: "#0a1628", borderRadius: 8, border: "1px solid #1e3a52", fontSize: 11, color: "#94a3b8", lineHeight: 1.6 }}>
                <strong style={{ color: "#fbbf24" }}>Key SM risk:</strong> Unlike a regular portfolio, your HELOC debt doesn't shrink with the market.
                You must be able to keep making mortgage + HELOC interest payments through a multi-year downturn without being forced to sell.
                The 2008–09 crash caused ~{etf.ticker === "VDY" ? "39" : etf.ticker === "XDIV" ? "41" : etf.ticker === "XEI" ? "45" : "40"}% drawdowns and recovery took ~2 years.
              </div>
            </div>

            {/* Volatility comparison */}
            <div style={S.card}>
              <h2 style={S.h2}>Annualised Volatility vs Net SM Return</h2>
              <p style={{ margin: "0 0 14px", fontSize: 11, color: "#94a3b8" }}>Lower-left = better (low risk, high return). Size reflects Sharpe ratio.</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                {tableData.map(e => (
                  <div key={e.ticker} style={{
                    ...S.card, background: "#080e16", flex: "1 1 160px",
                    border: `1px solid ${e.color}44`,
                    position: "relative"
                  }}>
                    <div style={{ fontWeight: 700, color: e.color, fontSize: 14, marginBottom: 8 }}>{e.ticker}</div>
                    <div style={{ fontSize: 11, color: "#94a3b8" }}>Net SM return: <strong style={{ color: e.netSM >= 0 ? "#34d399" : "#f87171" }}>{e.netSM >= 0 ? "+" : ""}{e.netSM.toFixed(1)}%</strong></div>
                    <div style={{ fontSize: 11, color: "#94a3b8" }}>Volatility: <strong style={{ color: "#fbbf24" }}>~{e.annualVol}%/yr</strong></div>
                    <div style={{ fontSize: 11, color: "#94a3b8" }}>Max drawdown: <strong style={{ color: "#f87171" }}>{e.maxDrawdown.toFixed(1)}%</strong></div>
                    <div style={{ fontSize: 11, color: "#94a3b8" }}>Sharpe: <strong style={{ color: e.sh > 1 ? "#34d399" : e.sh > 0 ? "#fbbf24" : "#f87171" }}>{e.sh.toFixed(2)}</strong></div>
                  </div>
                ))}
              </div>
              <p style={{ margin: "12px 0 0", fontSize: 10, color: "#2d5a7a" }}>
                Volatility estimates annualised from monthly data. Sharpe uses {RISK_FREE}% risk-free rate. Historical returns do not guarantee future results. Not financial advice.
              </p>
            </div>
          </>
        )}

      </div>
    </div>
  );
}
