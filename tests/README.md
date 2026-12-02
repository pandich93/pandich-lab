# Tests

## Pine reference set — `node tests/pine/run.mjs`
45 Pine v6 cases plus every script in `library/`, run through the app's own `/api/run`:
- `ta.*` (sma, ema, rma, wma, rsi, atr, tr, stdev, highest/lowest, cci, stoch, change, obv, vwap, bands, macd, crossover, pivots, supertrend) compared bar by bar with independent formulas in `tests/pine/ref.mjs` (TradingView definitions);
- sessions, `dayofweek`, `timeframe.change`, `request.security` (higher TF with `[1]`, another symbol, `security_lower_tf`);
- language: UDT + methods, map, matrix, arrays, enum inputs, `var`, `str.format`;
- what the chart receives: label/line/box caps, `extend`, tables with merges, shapes, fill, plotcandle/plotbar, polyline, linefill;
- strategy fills (next bar open) and `strategy.exit` stop/limit.

Without `--url` it starts its own server on Binance data (no MT5) and pins the data to one bar so all cases see the same history. Options: `--url http://127.0.0.1:3779`, `--symbol`, `--interval`, `--only <name>`, `--json out.json`. Exit code 1 if a case fails.

## Chart UI — `python3 tests/ui/chart_ui.py`
A real browser (Playwright + Chrome) on MOCK data: layout switches 1/2h/4/2v, window resize and the chat panel (Pine tables must follow the price pane), cell scripts surviving layout switches, symbol/TF switch, chart types, Bar Replay, legend remove/hide, plotcandle pane, polyline and linefill pixels, page errors. Needs `pip install playwright`; `--chrome` sets the browser path, `--url` uses a running app.
