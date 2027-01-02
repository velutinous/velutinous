@echo off
rem Double-click this file. The script policy is relaxed for this one run only.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1" %*
pause
