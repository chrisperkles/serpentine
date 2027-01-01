@echo off
rem Windows version of Serpentine.command: starts the local server (if needed) and opens Serpentine in Chrome.
cd /d "%~dp0"
set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
rem A portable Node in .\node (the offline Windows copy ships one) wins over any installed Node.
if exist "%~dp0node\node.exe" set "PATH=%~dp0node;%PATH%"
if not exist node_modules call npm install

powershell -NoProfile -Command "try { Invoke-WebRequest http://localhost:5199 -UseBasicParsing -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
  start "Serpentine server - close this window to stop" /min cmd /k "npx vite --port 5199 --strictPort"
  powershell -NoProfile -Command "for ($i=0; $i -lt 60; $i++) { try { Invoke-WebRequest http://localhost:5199 -UseBasicParsing -TimeoutSec 2 | Out-Null; break } catch { Start-Sleep -Milliseconds 500 } }"
)
rem Asking for the entry module makes Vite bundle its dependencies now, not while the window shows a blank page.
powershell -NoProfile -Command "try { Invoke-WebRequest http://localhost:5199/src/main.tsx -UseBasicParsing -TimeoutSec 90 | Out-Null } catch {}"

rem --app opens Serpentine in its own window without tabs or address bar; --start-fullscreen fills the screen.
rem Press F11 to leave full screen, Alt+F4 to close the window.
rem Without WebBluetoothNewPermissionsBackend Chrome has no navigator.bluetooth.getDevices() and forgets paired
rem devices on every reload. A flag here only counts when Chrome isn't already running; chrome://flags
rem (enable-web-bluetooth-new-permissions-backend) makes it stick, and the Devices panel says so when it's off.
set "FLAGS=--enable-features=WebBluetoothNewPermissionsBackend --disable-features=Translate"
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
  start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" %FLAGS% --app=http://localhost:5199 --start-fullscreen
) else (
  start "" msedge %FLAGS% --app=http://localhost:5199 --start-fullscreen
)
