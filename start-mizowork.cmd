@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [Mizowork] 需要安装 Node.js 22 或更高版本: https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules\" (
  echo [Mizowork] 首次运行，正在安装依赖...
  call npm install
  if errorlevel 1 (
    echo [Mizowork] 依赖安装失败。
    pause
    exit /b 1
  )
)

echo [Mizowork] 正在启动妙作本地工作台 http://127.0.0.1:5175
start "" powershell -NoProfile -WindowStyle Hidden -Command "for ($i=0; $i -lt 30; $i++) { try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:5175' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { Start-Process 'http://127.0.0.1:5175'; break } } catch {} Start-Sleep -Milliseconds 700 }"
call npm run dev
pause
