@echo off
setlocal
chcp 65001 >nul
rem Останавливаем именно Compose-проект из этой папки.
cd /d "%~dp0"
rem Добавляем путь установленного Docker только для текущего процесса командной строки.
if exist "%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin\docker.exe" set "PATH=%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin;%PATH%"
if exist "%ProgramFiles%\Docker\Docker\resources\bin\docker.exe" set "PATH=%ProgramFiles%\Docker\Docker\resources\bin;%PATH%"
rem stop останавливает контейнеры и сохраняет том SQLite вместе с пользовательскими записями.
docker compose stop
if errorlevel 1 (
  pause
  exit /b 1
)
echo Контейнеры остановлены. База данных сохранена.
pause
