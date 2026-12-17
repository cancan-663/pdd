@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto :NO_NODE

powershell -NoProfile -Command "$ErrorActionPreference='Stop'; try { $r = [Net.WebRequest]::Create('http://127.0.0.1:3456/api/health'); $r.Timeout = 800; $resp = $r.GetResponse(); $resp.Close(); exit 0 } catch { exit 1 }" >nul 2>nul
if not errorlevel 1 goto :ALREADY_RUNNING

if not exist "dist\server\index.js" goto :NEED_BUILD
if not exist "dist\client\index.html" goto :NEED_BUILD
goto :START_SERVER

:NEED_BUILD
echo 检测到尚未构建，正在执行 npm run build ...
call npm run build
if errorlevel 1 goto :BUILD_FAIL

:START_SERVER
echo 正在启动拼多多手机壳自动上架看板...
echo 启动后将自动打开浏览器: http://127.0.0.1:3456
echo 请勿关闭此黑色窗口，关闭后看板将停止运行。
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "$ProgressPreference='SilentlyContinue'; for ($i=0; $i -lt 50; $i++) { try { $r = [Net.WebRequest]::Create('http://127.0.0.1:3456/api/health'); $r.Timeout = 1000; $resp = $r.GetResponse(); $resp.Close(); Start-Process 'http://127.0.0.1:3456'; break } catch {} Start-Sleep -Milliseconds 300 }"
node --no-warnings dist\server\index.js
echo.
echo 看板服务已停止。
pause
exit /b 0

:ALREADY_RUNNING
echo 检测到看板服务已在运行，正在为您打开页面: http://127.0.0.1:3456
start "" "http://127.0.0.1:3456"
timeout /t 3 >nul
exit /b 0

:NO_NODE
echo 未检测到 Node.js，请先安装 Node.js (建议 v20 及以上) 后重试。
pause
exit /b 1

:BUILD_FAIL
echo 构建失败，请检查 Node.js 与 npm install 依赖安装情况。
pause
exit /b 1
