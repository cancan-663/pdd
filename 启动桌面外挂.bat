@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto :NO_NODE

if not exist "node_modules\electron" goto :NEED_INSTALL
if not exist "dist\server\index.js" goto :NEED_BUILD
if not exist "dist\client\index.html" goto :NEED_BUILD
goto :START_DESKTOP

:NEED_INSTALL
echo 检测到尚未安装依赖，正在执行 npm install ...
call npm install
if errorlevel 1 goto :FAIL

:NEED_BUILD
echo 正在构建桌面外挂前后端代码...
call npm run build
if errorlevel 1 goto :FAIL

:START_DESKTOP
echo 正在启动拼多多手机壳桌面端外挂（默认吸附在拼多多商家工作台右侧）...
echo 提示：关闭窗口将最小化到系统托盘，按 Alt+Shift+P 可随时呼出或隐藏。
call npx electron .
exit /b 0

:NO_NODE
echo 未检测到 Node.js，请先安装 Node.js (建议 v22 及以上) 后重试。
pause
exit /b 1

:FAIL
echo 构建或启动失败，请检查上方终端报错信息。
pause
exit /b 1
