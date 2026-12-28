// Eighteen-Hour Leaders: a long-only cross-sectional momentum bot for the
// agent-fun/bars-replay/v1 hello/batch/orders protocol. Every bar it records
// closes; every 12 bars (first decision after 18 bars of history) it ranks the
// universe by 18-bar momentum per unit of hourly volatility, holds up to the
// top 5 whose 18-bar momentum clears +0.2% (24% of equity each for four
// qualifiers, the same 96% gross spread thinner for five), and otherwise sits
// in cash. Orders decided on a bar fill at the next bar's open, so the bot
// never trades on information from the bar it fills in.
//
// Why this shape: the final window is only 72 hourly bars, fees plus slippage
// cost about 15 bps a side, and the guardrails ask for at least 8 trades and
// at most 25% drawdown. Rebalancing every 6 bars churned away its edge in
// local replay; a 12-bar holding rhythm with a positive-momentum gate kept
// the bot out of the dev window's broad downtrend (buy-and-hold lost about
// 8.6% there) while staying fully invested whenever several assets were
// genuinely rising. Volatility adjustment stops the wildest meme from
// winning the ranking on noise alone. A catastrophe guard exits a position
// that is down 10% from cost or falling faster than 7% over 6 bars, and a
// late-window fallback relaxes the gate if too few orders have been sent to
// meet the minimum-trades guardrail.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, BuyInput, OrderInput, SellInput } from './vendor/makefun-bars.ts';

const LOOKBACK = 18; // bars of momentum history before the first decision
const REBALANCE_EVERY = 12; // bars between ranking decisions
const TOP_N = 5; // most positions held at once; size scales down past four
const GATE = 0.002; // minimum 18-bar momentum (+0.2%) to qualify
const WEIGHT_BPS = 2400n; // 24% of equity per position (cap is 25%)
const FALLBACK_WEIGHT_BPS = 1800n; // smaller size when the gate is relaxed
const BAND_BPS = 150n; // ignore target drift under 1.5% of equity
const BUY_SLIPPAGE_BPS = 120;
const SELL_SLIPPAGE_BPS = 250; // exits should not be refused on a gap
const STOP_LOSS = 0.9; // exit below 90% of cost
const CRASH_6H = -0.07; // exit on a 6-bar fall worse than 7%
const MIN_ORDERS_BY = 54; // tradable bar index to start worrying about trade count
const MIN_ORDERS = 10; // orders sent by then, or the gate relaxes

const closes = new Map<string, number[]>();
let ordersSent = 0;

function pushClose(state: BarsState, symbol: string, rawClose: string): void {
  const info = state.symbols.get(symbol);
  if (info === undefined) return;
  const price = Number(BigInt(rawClose)) / 10 ** info.price_scale;
  if (!(price > 0)) return;
  const series = closes.get(symbol) ?? [];
  series.push(price);
  if (series.length > 96) series.shift();
  closes.set(symbol, series);
}

function momentum(symbol: string, bars: number): number | null {
  const series = closes.get(symbol);
  if (series === undefined || series.length <= bars) return null;
  const now = series[series.length - 1];
  const then = series[series.length - 1 - bars];
  return now / then - 1;
}

function hourlyVol(symbol: string): number {
  const series = closes.get(symbol);
  if (series === undefined || series.length < 3) return 0.01;
  const window = series.slice(-25);
  const rets: number[] = [];
  for (let i = 1; i < window.length; i++) rets.push(Math.log(window[i] / window[i - 1]));
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length;
  return Math.sqrt(variance);
}

interface Ranked {
  symbol: string;
  mom: number;
  score: number;
}

function rankUniverse(state: BarsState): Ranked[] {
  const ranked: Ranked[] = [];
  for (const { symbol } of state.hello.symbols) {
    const mom = momentum(symbol, LOOKBACK);
    if (mom === null) continue;
    ranked.push({ symbol, mom, score: mom / (hourlyVol(symbol) + 0.002) });
  }
  // Deterministic: score descending, symbol ascending on ties.
  ranked.sort((a, b) => b.score - a.score || (a.symbol < b.symbol ? -1 : 1));
  return ranked;
}

function decideTargets(state: BarsState, tradableIndex: number): Map<string, bigint> {
  const relaxGate = tradableIndex >= MIN_ORDERS_BY && ordersSent < MIN_ORDERS;
  const capBps = relaxGate ? FALLBACK_WEIGHT_BPS : WEIGHT_BPS;
  const picked = rankUniverse(state)
    .slice(0, TOP_N)
    .filter((entry) => relaxGate || entry.mom > GATE);
  // Four qualifiers get the full 24% each; a fifth qualifier spreads the same
  // 96% gross exposure thinner instead of leaning on cash sequencing.
  const spreadBps = picked.length === 0 ? capBps : 9600n / BigInt(picked.length);
  const weightBps = spreadBps < capBps ? spreadBps : capBps;
  const targets = new Map<string, bigint>();
  for (const entry of picked) {
    targets.set(entry.symbol, (state.equity * weightBps) / 10000n);
  }
  return targets;
}

function catastropheExits(state: BarsState, targets: Map<string, bigint> | null): SellInput[] {
  const sells: SellInput[] = [];
  for (const [symbol, held] of state.positions) {
    if (targets !== null && !targets.has(symbol)) continue; // rebalance sells it anyway
    const value = state.value(symbol, held.qty);
    const mom6 = momentum(symbol, 6);
    if (value * 100n < held.cost * 90n || (mom6 !== null && mom6 < CRASH_6H)) {
      sells.push({ side: 'sell', symbol, qty: held.qty, max_slippage_bps: SELL_SLIPPAGE_BPS });
      targets?.delete(symbol);
    }
  }
  return sells;
}

function rebalanceOrders(state: BarsState, targets: Map<string, bigint>): OrderInput[] {
  const band = (state.equity * BAND_BPS) / 10000n;
  const minNotional = BigInt(state.hello.fees.min_notional_quote_units);
  const orders: OrderInput[] = [];
  // Sells first: anything not targeted, or overweight beyond the band.
  for (const [symbol, held] of state.positions) {
    const value = state.value(symbol, held.qty);
    const target = targets.get(symbol) ?? 0n;
    if (value <= target + band) continue;
    const excess = value - target;
    const qty = target === 0n ? held.qty : (held.qty * excess) / value;
    if (qty > 0n) orders.push({ side: 'sell', symbol, qty, max_slippage_bps: SELL_SLIPPAGE_BPS });
  }
  // Buys: top up targeted positions that are short of target beyond the band.
  // Sell proceeds land at the next open and cannot fund this batch's buys, so
  // size against cash on hand and each symbol's weight room.
  let cash = state.cash;
  for (const [symbol, target] of targets) {
    const held = state.positions.get(symbol);
    const value = held === undefined ? 0n : state.value(symbol, held.qty);
    if (target <= value + band) continue;
    let spend = target - value;
    const room = state.weightRoom(symbol);
    if (spend > room) spend = room;
    if (spend > cash) spend = cash;
    if (spend < minNotional) continue;
    const buy: BuyInput = {
      side: 'buy',
      symbol,
      notional_quote_units: spend,
      max_slippage_bps: BUY_SLIPPAGE_BPS,
    };
    orders.push(buy);
    cash -= spend;
  }
  return orders;
}

await runBars({
  onBatch(state, batch) {
    for (const bar of batch.bars) pushClose(state, bar.symbol, bar.c);
    if (state.warmingUp) return [];
    const tradableIndex = batch.seq - state.warmupBars;
    const isRebalance =
      tradableIndex >= LOOKBACK && (tradableIndex - LOOKBACK) % REBALANCE_EVERY === 0;
    let orders: OrderInput[];
    if (isRebalance) {
      const targets = decideTargets(state, tradableIndex);
      const guardSells = catastropheExits(state, targets);
      const guardSymbols = new Set(guardSells.map((s) => s.symbol));
      orders = [
        ...guardSells,
        ...rebalanceOrders(state, targets).filter(
          (o) => !(o.side === 'sell' && guardSymbols.has(o.symbol)),
        ),
      ];
    } else {
      orders = catastropheExits(state, null);
    }
    orders = orders.slice(0, state.hello.caps.max_orders_per_bar);
    ordersSent += orders.length;
    return orders;
  },
});
