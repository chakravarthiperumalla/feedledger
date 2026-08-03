@echo off
REM Starts the FeedLedger server, then opens it in a clean browser window once it is
REM actually answering. A fixed sleep here used to be the whole wait: "npm start" now
REM also runs migrations before serving, and even without that a cold PC building
REM nothing is not guaranteed to beat any fixed guess -- undershoot it once and the
REM owner's first sight of the app is a connection-refused page. Poll the health
REM endpoint instead, with a real timeout and a clear message if it never comes up.
cd /d "%~dp0.."
start "" /min cmd /c "npm start"

set "HEALTH_URL=http://127.0.0.1:4600/api/health"
set /a TRIES=0
set /a MAX_TRIES=60

:waitloop
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri '%HEALTH_URL%' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>nul
if %ERRORLEVEL% EQU 0 goto ready

set /a TRIES+=1
if %TRIES% GEQ %MAX_TRIES% goto timedout
timeout /t 1 /nobreak >nul
goto waitloop

:timedout
echo FeedLedger did not answer at %HEALTH_URL% within %MAX_TRIES% seconds.
echo Check the minimized "npm start" window for errors -- a failed migration or a
echo missing client build (run "npm run build" from the repo root) are the most
echo likely causes.
exit /b 1

:ready
REM Chrome's app mode (no address bar, no tabs) is the nicest way to open this, but
REM "chrome" is not guaranteed to be on PATH or registered under that exact name on
REM every machine -- a shop PC may have Edge only, or Chrome installed somewhere
REM start can't resolve. Check a few likely locations before falling back to the
REM plain URL, which Windows hands to whatever the default browser is. A silent
REM no-op here would look like the app never started at all.
set "CHROME="
where chrome >nul 2>nul && set "CHROME=chrome"
if not defined CHROME if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined CHROME if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined CHROME if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" set "CHROME=%LocalAppData%\Google\Chrome\Application\chrome.exe"

if defined CHROME (
  start "" "%CHROME%" --app=http://localhost:4600
) else (
  REM No Chrome found anywhere -- open with whatever browser is set as default.
  start "" http://localhost:4600
)
