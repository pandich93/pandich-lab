#!/bin/bash
# Stand-in for Claude Code in tests: reads the prompt, runs Panda's commands, returns their output as the reply.
cat > /dev/null
OUT=$( { echo "== context"; node ql.mjs context --head 6; echo "== bars"; node ql.mjs bars 15m 3 2>&1 | tail -4; echo "== validate"; node ql.mjs validate '{"axes":{}}' 2>&1 | head -3; echo "== run+repaint"; printf "//@version=6\nindicator(\"t\")\nplot(close)\n" > t.pine; node ql.mjs run t.pine 2>&1 | head -2; node ql.mjs repaint t.pine 2>&1 | head -3; } 2>&1 )
python3 -c "import json,sys; print(json.dumps({'type':'assistant','message':{'content':[{'type':'text','text':sys.argv[1]}]}}))" "$OUT"
echo '{"type":"result","is_error":false,"result":"ok","num_turns":1,"total_cost_usd":0,"usage":{"input_tokens":1,"output_tokens":1}}'
