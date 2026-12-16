@echo off
setlocal
chcp 65001 >nul
rem Команды Compose выполняются в папке, где лежит compose.yaml.
cd /d "%~dp0"
rem Ищем стандартную установку Docker Desktop, не меняя системные настройки PATH.
if exist "%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin\docker.exe" set "PATH=%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin;%PATH%"
if exist "%ProgramFiles%\Docker\Docker\resources\bin\docker.exe" set "PATH=%ProgramFiles%\Docker\Docker\resources\bin;%PATH%"
where docker >nul 2>nul
if errorlevel 1 (
  echo Установите Docker Desktop и включите Linux-контейнеры.
  pause
  exit /b 1
)
rem Проверяем готовность Docker Engine: наличия одной команды docker недостаточно.
docker info >nul 2>nul
if errorlevel 1 (
  echo Запустите Docker Desktop и дождитесь готовности.
  pause
  exit /b 1
)
rem Собираем образы, запускаем контейнеры фоном и ждём их HTTP-healthcheck.
docker compose up --build -d --wait --wait-timeout 60
if errorlevel 1 (
  echo Не удалось запустить приложение. Проверьте Docker Desktop и свободен ли порт 3002.
  pause
  exit /b 1
)
echo Откройте http://localhost:3002
echo Остановка приложения: stop-docker.cmd
pause
