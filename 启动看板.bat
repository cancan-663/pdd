@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动拼多多手机壳自动上架看板...
start "" http://localhost:3456
npm start
pause
