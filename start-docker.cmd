@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
if exist "%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin\docker.exe" set "PATH=%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin;%PATH%"
if exist "%ProgramFiles%\Docker\Docker\resources\bin\docker.exe" set "PATH=%ProgramFiles%\Docker\Docker\resources\bin;%PATH%"
where docker >nul 2>nul
if errorlevel 1 (
  echo Установите Docker Desktop и включите Linux-контейнеры.
  pause
  exit /b 1
)
docker info >nul 2>nul
if errorlevel 1 (
  echo Запустите Docker Desktop и дождитесь готовности.
  pause
  exit /b 1
)
docker compose up --build -d --wait --wait-timeout 60
if errorlevel 1 (
  echo Не удалось запустить приложение. Проверьте Docker Desktop и свободен ли порт 3002.
  pause
  exit /b 1
)
echo Откройте http://localhost:3002
echo Остановка приложения: stop-docker.cmd
pause
