#!/bin/bash
# Stand-in for Claude Code: a research session with the hypothesis journal (plan → validate → lesson → derived idea → summary).
cat > /dev/null
cat > r.json <<'J'
{"goal":"journal test","ideas":[{"id":"I1","name":"EMA cross","mechanism":"trend","entry":"ema9 crosses ema21","exit":"opposite cross","refute":"DSR<=0","testable":"yes"},{"id":"I2","name":"RSI fade","mechanism":"mean reversion","entry":"rsi<30","exit":"rsi>50","refute":"DSR<=0","testable":"yes"}]}
J
printf '//@version=6\nstrategy("I1 EMA cross", overlay=true)\nf = input.int(9, "Fast")\ns = ta.ema(close, 21)\nif ta.crossover(ta.ema(close, f), s)\n    strategy.entry("L", strategy.long)\nif ta.crossunder(ta.ema(close, f), s)\n    strategy.close("L")\n' > I1.pine
echo '{"idea":"I1","file":"I1.pine","axes":[{"key":"Fast","values":[5,9]}],"bars":3000}' > v1.json
OUT=$( {
 echo "== plan"; node ql.mjs research-plan --file r.json
 echo "== note-early"; node ql.mjs research-note I1 too early
 echo "== validate"; V=$(node ql.mjs validate --file v1.json 2>&1); echo "$V" | head -2
 ID=$(echo "$V" | grep -o 'validate-status [a-z0-9]*' | head -1 | cut -d' ' -f2); [ -n "$ID" ] && node ql.mjs validate-status "$ID" --head 2
 echo "== note"; node ql.mjs research-note I1 edge only in trending months, dies at 2x costs
 echo "== append-nowhy"; node ql.mjs research-plan '{"append":true,"ideas":[{"id":"I3","name":"EMA cross + ADX","parent":"I1","testable":"yes"}]}'
 echo "== append-badparent"; node ql.mjs research-plan '{"append":true,"ideas":[{"id":"I3","name":"x","parent":"I9","why":"y","testable":"yes"}]}'
 echo "== append"; node ql.mjs research-plan '{"append":true,"ideas":[{"id":"I3","name":"EMA cross + ADX filter","parent":"I1","why":"I1 lesson: edge only in trending months","testable":"yes"}]}'
 echo "== summary"; node ql.mjs research-summary
} 2>&1 )
python3 -c "import json,sys; print(json.dumps({'type':'assistant','message':{'content':[{'type':'text','text':sys.argv[1]}]}}))" "$OUT"
echo '{"type":"result","is_error":false,"result":"ok","num_turns":1,"total_cost_usd":0,"usage":{"input_tokens":1,"output_tokens":1}}'
