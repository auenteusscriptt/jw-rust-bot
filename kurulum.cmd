@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if not exist .env copy /y .env.example .env >nul
call npm.cmd ci --include=dev || goto failed
call npm.cmd run build || goto failed
echo Kurulum tamamlandi. .env dosyasini kontrol edip baslat.cmd dosyasini calistirin.
pause
exit /b 0
:failed
echo Kurulum basarisiz. Yukaridaki hata mesajini kontrol edin.
pause
exit /b 1
