@echo off
title BIST100 Analist - Veritabani Aktar
cd /d "%~dp0"
echo BIST100 Analist veritabani aktarma araci...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0veritabani-aktar.ps1"
echo.
pause
