#!/bin/zsh
# Every route in the iOS simulator with the iPad's "Fast" graphics: does it load, how much memory, what stands in the lane.
#   scripts/ios-routes.sh                  all routes, about 30 s each
#   scripts/ios-routes.sh rio london       only these
#   SIM="iPad (A16)"  WORK=/some/folder    another simulator, another place for the test app, logs and pictures
# One route and one simulator at a time. A route in the "PROBLEM" lines at the end needs a look.
set -u
cd "${0:A:h}/.."
export DEVELOPER_DIR=${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}
WORK=${WORK:-${TMPDIR:-/tmp}/serpentine-ios-routes}; OUT=$WORK/out; ID=at.skyline.serpentine; MAX=100
APP=$WORK/dd/Build/Products/Debug-iphonesimulator/App.app
mkdir -p $OUT
ROUTES=("$@"); [ $# = 0 ] && ROUTES=(${(f)"$(ls public/routes/*.json | xargs -n1 basename | sed 's/\.json$//' | grep -v '^index$')"})
# the last one listed has the newest iOS; the app needs 27
U=$(xcrun simctl list devices available | grep -F "${SIM:-iPad}" | tail -1 | grep -oE '[0-9A-F-]{36}')
[ -n "$U" ] || { echo "no simulator named ${SIM:-iPad}"; exit 1; }

npm run build > $WORK/build.log 2>&1 || { tail -20 $WORK/build.log; exit 1; }
if [ ! -d $APP ]; then
  npx cap sync ios >> $WORK/build.log 2>&1
  xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug -destination "id=$U" -derivedDataPath $WORK/dd -quiet build >> $WORK/build.log 2>&1 || { grep error: $WORK/build.log; exit 1; }
fi
rm -rf $APP/public/assets; cp -R dist/. $APP/public/
# the probe moves the point that "Fast" measures distances from
JS=$(grep -lE '\{on:!1,eye:' $APP/public/assets/*.js | head -1)
[ -n "$JS" ] || { echo "src/engine/lite.ts changed: the hook for lite.eye is gone, the lane check would be blind"; exit 1; }
perl -pi -e 's/\{on:!1,eye:/window.__lite={on:!1,eye:/' $JS

xcrun simctl boot $U 2>/dev/null; xcrun simctl bootstatus $U > /dev/null 2>&1
for R in $ROUTES; do
  python3 - $APP/public/index.html scripts/ios-routes-probe.js $R <<'P'
import sys, re
page, probe, route = sys.argv[1:]
s = re.sub(r'<script id="t">.*?</script>', '', open(page).read(), flags=re.S)
open(page, 'w').write(s.replace('<head>', '<head><script id="t">' + open(probe).read().replace('__R__', route) + '</script>', 1))
P
  xcrun simctl terminate $U $ID 2>/dev/null; xcrun simctl install $U $APP
  xcrun simctl launch --console-pty $U $ID > $OUT/$R.log 2>&1 &
  T0=$SECONDS; : > $OUT/$R.mem; SHOT=0
  while (( SECONDS - T0 < MAX )); do
    P=$(pgrep -f "CoreSimulator.*WebContent" | tail -1)
    [ -n "$P" ] && ! grep -aq LANE $OUT/$R.log && echo "$P $(footprint -p $P 2>/dev/null | grep -oE 'Footprint: [0-9.]+ .B')" >> $OUT/$R.mem
    if [ $SHOT = 0 ] && grep -aq READY $OUT/$R.log; then sleep 5; xcrun simctl io $U screenshot $OUT/$R.png > /dev/null 2>&1; SHOT=1; fi
    grep -aqE " DONE|TERR sweep" $OUT/$R.log && break
    sleep 0.6
  done
  echo "== $R $((SECONDS - T0)) s, $(awk '{v=$3; if($4=="GB")v*=1024; if($4=="KB")v/=1024; if(v>m)m=v; if(v)l=v} END{printf "%d MB at most, %d MB riding", m, l}' $OUT/$R.mem)"
  grep -aoE "(INFO|TERR|TREJ|PARTIAL|GROUND|SWEEP|HIT) .*" $OUT/$R.log | cut -c1-220
  grep -aq " DONE" $OUT/$R.log || echo "PROBLEM $R: the check did not finish"
  grep -aqE "TERR|TREJ" $OUT/$R.log && echo "PROBLEM $R: script errors"
  [ $(cut -d' ' -f1 $OUT/$R.mem | sort -u | wc -l) -gt 1 ] && echo "PROBLEM $R: the page was restarted"
done | tee $OUT/summary.txt
xcrun simctl shutdown $U
echo; grep PROBLEM $OUT/summary.txt || echo "no route failed"; echo "logs and pictures: $OUT"
