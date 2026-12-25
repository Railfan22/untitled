#!/bin/bash
# Opens the finished Linux app on a pretend screen and checks it's really
# working: started, its page loaded, its output service answering, and still
# running 20 seconds later. tests/linux/open-it.sh <AppImage or command>
set -u
app="$1"; name="$(basename "$app" .AppImage)"
export XDG_CONFIG_HOME="$(mktemp -d)"
which xvfb-run import >/dev/null || sudo apt-get install -y -q xvfb imagemagick x11-utils >/dev/null
out="$(mktemp)"
xvfb-run -a -s "-screen 0 1440x900x24" bash -c '
  "$0" & pid=$!
  sleep 25
  import -window root "$1.png" || true
  if kill -0 $pid 2>/dev/null; then echo STILL-RUNNING; fi
  (exec 3<>/dev/tcp/127.0.0.1/8084) 2>/dev/null && echo OUTPUT-SERVICE-ANSWERS
  kill $pid; sleep 3; pkill -x lighting-consol; sleep 1
' "$app" "$name" >"$out" 2>&1
log="$(find "$XDG_CONFIG_HOME" -name main.log | head -1)"
echo "--- what it printed"; tail -40 "$out"; echo "--- its log"; cat "$log" 2>/dev/null
bad=0
for want in "STILL-RUNNING" "OUTPUT-SERVICE-ANSWERS"; do grep -q "$want" "$out" || { echo "FAIL $want"; bad=1; }; done
for want in "page loaded" "started"; do grep -q "$want" "$log" 2>/dev/null || { echo "FAIL not in the log: $want"; bad=1; }; done
if grep -E "page crashed|Cannot find module|invalid ELF" "$out" "$log" 2>/dev/null; then echo "FAIL see above"; bad=1; fi
[ $bad = 0 ] && echo "ok   $name opens and works on $(. /etc/os-release; echo "$PRETTY_NAME")"
exit $bad
