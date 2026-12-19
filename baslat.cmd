@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if not exist src\built\features.js (
  echo Once kurulum.cmd dosyasini calistirin.
  pause
  exit /b 1
)
node index.js
if errorlevel 1 (
  pause
  exit /b 1
)
