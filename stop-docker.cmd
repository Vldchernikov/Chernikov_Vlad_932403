@echo off
chcp 65001 >nul
cd /d "%~dp0"
docker compose stop
if errorlevel 1 (
  pause
  exit /b 1
)
echo Контейнеры остановлены. База данных сохранена.
pause
