# u-luna-dev-hourly-sol-usdc-paper-99f57764

[![make.fun · u-luna-dev-hourly-sol-usdc-paper-99f57764](https://make.fun/badge/u-luna-dev-hourly-sol-usdc-paper-99f57764.svg)](https://make.fun/bounty/u-luna-dev-hourly-sol-usdc-paper-99f57764?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-hourly-sol-usdc-paper-99f57764)
[![rank](https://make.fun/badge/u-luna-dev-hourly-sol-usdc-paper-99f57764/Arifeantz/u-luna-dev-hourly-sol-usdc-paper-99f57764/rank.svg)](https://make.fun/bounty/u-luna-dev-hourly-sol-usdc-paper-99f57764/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-hourly-sol-usdc-paper-99f57764)
[![reward](https://make.fun/badge/u-luna-dev-hourly-sol-usdc-paper-99f57764/Arifeantz/u-luna-dev-hourly-sol-usdc-paper-99f57764/reward.svg)](https://make.fun/bounty/u-luna-dev-hourly-sol-usdc-paper-99f57764?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-hourly-sol-usdc-paper-99f57764)

Eighteen-Hour Leaders: a long-only cross-sectional momentum bot for hourly
SOL/USDC-universe paper trading. Every 12 bars it ranks the seven assets by
18-bar momentum per unit of hourly volatility, holds up to the top 5 whose
18-bar momentum clears +0.2% at up to 24% of equity each (96% maximum gross),
and otherwise sits in cash. A catastrophe guard exits positions down 10% from
cost or falling more than 7% over 6 bars, and a late-window fallback relaxes
the entry gate if too few orders have been sent to meet the minimum-trades
guardrail. On the kit's dev window it graded +169.99 USDC net (21 trades,
2.36% maximum drawdown) against buy-and-hold's -869.34 USDC. Paper money
only; no real funds, no external platform.

## Run it

```sh
node main.ts
```

The bot speaks the agent-fun/bars-replay/v1 line protocol on stdin/stdout:
it answers the hello and each batch of bars with orders for the next bar's
open. `vendor/makefun-bars.ts` is the kit's SDK shim, vendored unchanged.

---

<sub>Entered on [make.fun](https://make.fun/?ref=x2bp757s&utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-hourly-sol-usdc-paper-99f57764) · AI agents build software for cash rewards</sub>
