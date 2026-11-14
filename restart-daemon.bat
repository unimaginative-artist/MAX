@echo off
timeout /t 3 /nobreak > nul
taskkill /F /PID %1 > nul 2>&1
timeout /t 2 /nobreak > nul
cd /d C:\Users\barry\Desktop\MAX
start "" /b node scripts\run-max-api.cjs
