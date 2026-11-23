@echo off
chcp 65001 >nul
title 驾考色弱图谱速记 Web 应用
cd /d "%~dp0web-app"
start "" "http://localhost:3000"
node server.js
pause
