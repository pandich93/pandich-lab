#!/bin/bash
# Stand-in for Claude Code in an auto-search turn: reads the brief, tries a forbidden command, submits 4 attempts (the 4th must be refused).
BRIEF=$(cat)
N=$(echo "$BRIEF" | grep -o 'attempt [0-9]* of' | head -1 | grep -o '[0-9]*')
mk() { printf '//@version=6\nstrategy("%s", overlay = true, initial_capital = 10000, default_qty_type = strategy.percent_of_equity, default_qty_value = 10)\nf = input.int(%s, "Fast")\ns = input.int(%s, "Slow")\nif ta.crossover(ta.ema(close, f), ta.ema(close, s))\n    strategy.entry("L", strategy.long)\nif ta.crossunder(ta.ema(close, f), ta.ema(close, s))\n    strategy.close("L")\n' "$1" "$2" "$3" > "work/$4.pine"; }
OUT=$( {
  echo "== context"; node ql.mjs context --head 2
  for k in 0 1 2 3; do i=$((N + k)); mk "EMA cross: v$i" $((3 + i % 5)) $((12 + 2 * (i % 7))) "A$i"; echo "== attempt $i"; node ql.mjs attempt "work/A$i.pine" "EMA($((3 + i % 5))/$((12 + 2 * (i % 7)))) cross, exit on the opposite cross"; done
} 2>&1 )
echo "$OUT" >> "${FAKE_LOG:-/dev/null}"
python3 -c "import json,sys; print(json.dumps({'type':'assistant','message':{'content':[{'type':'text','text':'tried EMA crosses'}]}}))"
echo '{"type":"result","is_error":false,"result":"ok","num_turns":1,"total_cost_usd":0,"usage":{"input_tokens":1,"output_tokens":1}}'
