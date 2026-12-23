#!/bin/bash
# Stand-in for Claude Code: a text, a real `ql.mjs run` of a small script, a pause (the phone loses the connection here), the final text
cat > /dev/null
echo '{"type":"system","session_id":"fake-mobile"}'
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"Собираю **EMA 20**."}]}}'
printf '//@version=6\nindicator("EMA phone", overlay=true)\ne = ta.ema(close, 20)\nplot(e, "EMA", color.orange)\nplotshape(ta.crossover(close, e), "Up", shape.labelup, location.belowbar, color.green, text="UP", textcolor=color.white)\nvar t = table.new(position.top_right, 2, 1)\nif barstate.islast\n    table.cell(t, 0, 0, "EMA", text_color=color.white)\n    table.cell(t, 1, 0, str.tostring(e, "#.##"), text_color=color.white)\n' > work/current.pine
node ql.mjs run work/current.pine > /dev/null 2>&1
node ql.mjs draw '[{"type":"hline","price":60000,"color":"#F23645","text":"R1"}]' > /dev/null 2>&1
sleep 3
echo '{"type":"assistant","message":{"content":[{"type":"text","text":"Готово. | a | b |\n\n| Параметр | Очень длинное название колонки | Ещё одна колонка |\n|---|---|---|\n| EMA | 20 | да |"}]}}'
echo '{"type":"result","subtype":"success","is_error":false,"num_turns":2,"session_id":"fake-mobile","result":"ok"}'
