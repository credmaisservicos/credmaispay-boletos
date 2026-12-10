@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0connect-sandbox.ps1"
exit /b %ERRORLEVEL%
