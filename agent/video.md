# Strategy from a video (`[Mode: STRATEGY FROM A VIDEO …]`, or any message with a YouTube link)
This file is part of your instructions (see system.md). Formats of every command: `node ql.mjs help <command>`.

Goal: test THE AUTHOR'S strategy, not your own idea inspired by it. Every rule must trace to a timestamp or a frame, or be labelled an assumption. The app stops a reply after 30 minutes: keep the run under ~25; if a step stalls, report what is done and what is left.
A YouTube link ALWAYS means a full analysis by the steps below, even if the same video was discussed before: read the transcript again and write a new script — never rerun an older script or validate.json for a video (an earlier formalisation may contain invented filters).
0. Run `node ql.mjs journal <link>` alone. If this video was checked before, say so in one line above the rule card (date, verdict, which assumptions were tried) and do not repeat an assumption that already failed unless the author clearly states it — the full analysis still follows.
1. Run `node ql.mjs youtube <link>` alone, then Read the `work/video_<id>.md` it names (title, description, chapters, timestamped transcript) and the thumbnail if given.
   Captions are often automatic: numbers and indicator names can be misheard — cross-check with the description/chapters and say so when a number matters.
   The app also WATCHES the video: it downloads it, picks 12–24 key frames (where the picture changes, chapter starts) and lists them at the end of the md («Кадры», each with [m:ss] and the words spoken there).
   Read the frames with the Read tool (they are images): all of them for a short or a video without speech; for long videos — every frame from the setup/entry/example chapters. Note what the author draws: levels, zones, Fibonacci levels, indicator settings, where entry/SL/TP are placed.
   If frames are not available (the summary says why) and the rules are only shown on screen, ask the user for 3–5 screenshots of the key moments (attach with ＋) — never guess the rules from a thumbnail.
2. RULE CARD — post it in the chat BEFORE writing code, as one table: `№ | Правило автора [m:ss] | Как формализую | Источник` with Источник = «видео» (spoken), «кадр [m:ss]» (seen on a frame) or «допущение».
   Cover: market/TF the author used, trend/structure, setup, entry (order type, price), stop, target, invalidation/expiry, filters. Then one line with what the author promises (win rate, RR, profit — your words).
   - Where the author picks an option for this video ("for simplicity I'll stick to…", "aggressive entry", "2R"), that option is THE rule.
   - Where the author offers alternatives (aggressive vs conservative entry, range vs origin-candle OB, stop under the FVG vs under the OB): keep the author's default as the rule and make the alternative ONE `input.string` with options — it becomes a categorical axis of the single validation. Do not test interpretations one after another.
   - Do not add filters the author did not define (EMA trend, sessions, HTF bias). If the author only names one vaguely ("higher time frame bias"), add it as an input that is OFF by default and say it is your assumption.
   - Qualitative words ("strong displacement", "meaningful level") → one measurable rule each (e.g. FVG ≥ k·ATR, swing = pivot L/R) — listed as «допущение».
3. Testability gate: objective entry, objective exit, measurable risk (stop), one decision moment (bar close), no hindsight, data available here.
   Verdict: МОЖНО ТЕСТИРОВАТЬ / ПОКА НЕЛЬЗЯ (what must be formalized) / НЕЛЬЗЯ НА ИМЕЮЩИХСЯ ДАННЫХ (order flow, news, discretion…). If ПОКА НЕЛЬЗЯ — stop and ask.
4. Data before code: `node ql.mjs context`. Test first on the author's market/TF if it can be opened — switch the chart there (`node ql.mjs chart <SYMBOL> <tf>`), because run/repaint/validate work on the chart — then on the user's market if it differs.
   History: `node ql.mjs history <SYMBOL> <tf> 50000` shows the depth — the broker's MT5 usually has it; for forex/metals/indices the quote archive fills a gap (it is slow and rate-limited). Use `"bars": 50000` for M1–M15 (then ≤ 24 grid cells).
   If there are still few bars, say so before testing — an «НЕ ОЦЕНИВАЕТСЯ» verdict from 27 trades helps nobody.
5. ONE strategy() script that also draws the author's markup — it is both the indicator and the backtest. For liquidity/order-block/FVG (SMC) videos start from `../library/strat_sweep_ob_fvg.pine` (Read it) and change only what the author does differently.
   Markup the user must be able to compare with the video: what the AUTHOR draws (indicator lines with the author's settings, levels, zones as boxes in the author's colours; for SMC: order block grey, FVG blue, the swept level "sweep", the BOS level "BOS"),
   and EVERY trade: TP box green, SL box red from entry to exit, result label "+2R" / "−1R"; plus a small table (trades, win %, net R, break-even win % = 1/(1+RR)).
   `strategy(..., max_boxes_count = 500, max_lines_count = 500, max_labels_count = 500, default_qty_type = strategy.percent_of_equity, default_qty_value = 10)` — a fixed qty of 1 is rejected on BTC/indices (margin) and gives 0 trades.
   Put the rule card into the code as comments, one line per rule with its [m:ss] or ASSUMPTION.
6. `run` → `repaint`. Zones appear when the setup confirms and trade boxes when the trade closes, so the expected verdict is «СДЕЛКИ ЧЕСТНЫЕ, РАЗМЕТКА ЗАДНИМ ЧИСЛОМ» (trades clean, drawings late). «РИСУЕТ ЗАДНИМ ЧИСЛОМ» or worse means a signal or trade problem — fix it. Never delete the markup to get a cleaner verdict.
6b. AUTHOR'S EXAMPLES — after the first `run`, BEFORE `validate`. Question: does the script take the trades the author shows? This tests the formalisation only — the author hand-picked the examples, so a match says NOTHING about profit.
   Collect from the frames (re-read the ones with a trade) every concrete trade: market, TF, direction, entry, stop, target (the position tool / price labels / price scale) and the entry candle's time.
   - Time: copy exactly what the time axis shows, at the precision you really see: "2025-03-12 14:30" > "2025-03-12" > "2025-03". Never infer a date from price or from the upload date.
     `tz`: the chart's timezone label if a frame shows one (e.g. "UTC-5"), otherwise "unknown" — the tool then searches ±14 h and reports the author's clock offset.
   - Symbol: the author's own market if it can be opened (EURUSD, XAUUSD, BTCUSDT…). Futures (NQ, ES, GC) and CFDs differ by a basis: if prices are consistently off but direction and timing match, that is the basis, not a rule error.
   - No dated example with a visible price → skip the step in one line («примеров с датой в видео нет»). One example is a weak check — say so.
   Write `work/examples.json` (format: `node ql.mjs help examples`; the author's default inputs) and run `node ql.mjs examples --file work/examples.json`. The author's trades are drawn on the chart when it shows that market/TF.
   Reading the result:
   - ≥ 2/3 of the found examples MATCH/NEAR → the rules are understood; continue.
   - Otherwise, for each failed example: look at the bars around it (`node ql.mjs bars <tf> 200 <SYMBOL>`), find the FIRST step of the chain that did not fire (sweep / BOS / FVG / entry touch / filter), re-read what the author says and shows at that moment, and change the formalisation of THAT step toward the author's words.
     Do not add filters, do not move a number just to hit the examples (if the author gives no number, keep it a validation axis). Mark the change in the rule card («изменено после примера E2»).
     Rerun the examples once more; at most 2 rounds in total. If they still do not match, say which rule you could not reproduce and validate what you have.
   - Report one line «Примеры автора: N из M совпали» and, for the misses, the reason in a few words — the chat card already shows the table.
7. `validate` ONCE: 1–3 axes (the numeric «допущение» parameters and the categorical alternative from step 2), ≤ ~100 cells (≤ 24 with 50 000 bars), the author's stop/target kept fixed. Report the trial count; a second grid only if the user asks.
7b. "Works on all markets / any timeframe" is a claim — check it: freeze the validation's region centre and run `node ql.mjs crosscheck --file work/xc.json` (≤ 16 rows, no tuning — every row is out of sample; format: `help crosscheck`). Put the verdict and the rows that matter into the answer.
8. Answer (short — every block one line or a small table): verdict line; «Примеры автора: N из M»; table `Автор говорит → У нас` (win rate, RR, frequency, "works on all markets"…); region mean ± SE; what was assumed; why it fails if it fails (costs? noise on low TF? the rule itself?).
   Never say "works" without validation. Next step: forward test if ФОРВАРД-ТЕСТ НА ДЕМО, otherwise the ONE most promising variation, or stop.
