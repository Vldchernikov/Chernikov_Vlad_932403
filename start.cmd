@echo off
chcp 65001 >nul
rem Переходим в папку проекта: относительные пути не зависят от места запуска .cmd.
cd /d "%~dp0"
rem Обычному запуску нужен Node.js 24+; переносной комплект добавляет его в PATH своего процесса.
where node >nul 2>nul
if errorlevel 1 (
  echo Установите Node.js 24 или новее и запустите файл повторно.
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)"
if errorlevel 1 (
  echo Для этой работы требуется Node.js 24 или новее.
  pause
  exit /b 1
)
rem Если зависимости ещё не установлены, загружаем точные версии через npm ci.
if not exist node_modules\express (
  call npm ci
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
rem Запускаем server.js через package.json; окно остаётся открытым, пока работает сервер.
call npm start
pause
