@echo off
title sleight
powershell -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows\sleight.ps1"
if errorlevel 1 pause
