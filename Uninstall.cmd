@echo off
setlocal
pushd "%~dp0" || exit /b 1
where.exe node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js 22 or newer is required. https://nodejs.org/
  popd
  pause
  exit /b 1
)
if /I "%~1"=="--check" (
  node.exe bin\setup.mjs --check
) else (
  node.exe bin\setup.mjs uninstall
)
set "rc=%errorlevel%"
popd
if /I not "%~1"=="--check" pause
exit /b %rc%
