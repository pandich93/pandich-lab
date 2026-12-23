# Pandich Lab on the iPhone

**English** · [Русский](README.ru.md) · [O'zbekcha](README.uz.md)

The phone shows the chart, the Panda chat and the signals. The chart is shared with the PC: drawings, indicators with their settings and the watchlist are on both devices and can be changed from either. The PC does all the work, so it must be on with Pandich Lab running. The app opens **in your home network only**. Signals and `/status` work in Telegram from anywhere.

## On the PC (once)

1. Open Pandich Lab → Settings → the **iPhone** card → "Turn on iPhone access". If Windows asks about network access, tick **private networks only** and press Allow.
2. **Windows.** If the phone cannot open the address, the iPhone card has a ready command. Copy it, open PowerShell **as administrator**, paste and run. It opens port 3790 for the private network only, and only for devices in it.
   To keep the PC awake while plugged in, add ` -NoSleep` to the command (the screen still turns off). To remove the rule, add ` -Remove`.
   **macOS.** If the system asks about incoming connections, press Allow. Turn sleep off in System Settings → Energy (or Battery → Options).
3. Give the PC a permanent address: find DHCP reservation in the router settings and bind the PC to its current address. Otherwise the address may change after a router restart and the icon will stop opening.

## On the iPhone

1. Join the same Wi-Fi as the PC. A guest network usually does not work: it isolates devices.
2. Open the address from the iPhone card in Safari, for example `http://192.168.1.5:3790`.
3. Share → Add to Home Screen → Add. Do not enter the code in Safari yet: the icon may keep its own sign-in.
4. Open Pandich Lab from the icon. On the PC press "Show code" and enter the 6 digits. The code works once, lives 10 minutes and is cancelled after 5 mistakes. The sign-in lasts 180 days from the last use.

Lost the phone? Settings → iPhone → Disconnect next to it.

## The chart on the phone

- **The pencil** opens the same tools as on the PC: lines, Fibonacci, Gann, patterns, shapes, positions, volume profile, VWAP. The triangle next to a tool shows its whole group.
- Draw by tapping the points or with one stroke of the finger. Tap a drawing to select it; a selected one can be moved, changed and deleted.
- **ƒ** adds indicators. **An indicator's name on the chart** opens its menu: settings, code, hide, change with Panda, checks, remove.
- **Settings** open under the chart: inputs, colours and line widths change at once, Cancel puts everything back.
- **The Pine editor** (the indicator's menu → Code, or ƒ → Write your own in the editor): coloured code, function suggestions and a row of symbols above the keyboard, a jump to the line with an error. Save adds a new file to My scripts on the PC, earlier versions stay. Unfinished code is not lost.
- **⋯** next to the timeframes: other timeframes, chart type, price scale.
- **A long press** shows the bar's prices and **＋**: an alert, a line or a question to Panda at that price.
- In the chat **＋** attaches a chart snapshot or a photo.
- The phone and the PC keep their own symbol and timeframe: one does not switch the other.
- The Desk, auto-search, Replay and multi-chart stay on the PC.

## Telegram

1. In [@BotFather](https://t.me/BotFather) create a bot (`/newbot`) and copy the token.
2. Send your bot any message.
3. In Pandich Lab: Settings → Telegram → Set up, paste the token. The chat is found by itself. **Check that it shows your name.**

The bot sends Watch signals and price alerts and answers `/status` only in a private chat with you. The token stays in the app's data folder on your computer. Only one program may poll a bot: do not use the same token in two copies of Pandich Lab.

## If it does not work

| What you see | What to check |
|---|---|
| Safari does not open the address | Same Wi-Fi; the network is marked Private in Windows; the command from step 2 was run; VPN is off on both devices |
| "PC is offline" | The PC is awake and Pandich Lab is running. The screen goes away by itself |
| A Safari error when opening the icon | The PC is off. Over plain `http` the iPhone does not keep the page, so you see Safari's error instead of ours |
| A port error in the iPhone card | Two copies of Pandich Lab are running (installed and from a folder): keep one |
| The icon stopped opening | The PC's address has changed, see step 3 |

## Security

- The main server still listens on `127.0.0.1` only. The phone uses a separate port that is off by default.
- The port answers only devices of the same private subnet. The phone can reach the chart, drawings, indicators, chat, strategy checks and signals, and can save Pine scripts as new files. Settings, installers, the Desk and server control are closed.
- Do not forward port 3790 on the router.
- The connection inside the home network is not encrypted (`http`), so turn access on only in a network you trust.
