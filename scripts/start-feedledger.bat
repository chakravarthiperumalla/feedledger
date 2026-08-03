@echo off
REM Starts the FeedLedger server, then opens it in a clean browser window.
cd /d "%~dp0.."
start "" /min cmd /c "npm start"
timeout /t 5 /nobreak >nul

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
