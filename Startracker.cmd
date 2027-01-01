@echo off
rem Double-click on Windows to start Startracker and open it in the browser.
title Startracker
cd /d "%~dp0"
if not exist "tools\serve.mjs" goto zipped
where node >nul 2>nul
if errorlevel 1 goto nonode
node tools\serve.mjs --open
if errorlevel 1 pause
exit /b

:zipped
echo Extract the whole ZIP first, then double-click Startracker in the extracted folder.
pause
exit /b 1

:nonode
echo Startracker needs Node.js. Install the LTS version from https://nodejs.org, then double-click this file again.
pause
exit /b 1
