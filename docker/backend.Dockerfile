# Первый этап устанавливает зависимости по lockfile; digest закрепляет точное содержимое базового образа.
FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
# npm ci использует зафиксированные версии; зависимости разработки и install-скрипты здесь не нужны.
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

# Второй этап формирует рабочий образ: копируем готовые зависимости и только серверные исходники.
FROM node:24.22.3-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS runtime
# Внутренний порт, путь файла БД и часовой пояс передаются приложению через переменные окружения.
ENV NODE_ENV=production PORT=3002 DB_PATH=/app/data/habits.sqlite APP_TIME_ZONE=Asia/Tomsk
WORKDIR /app
# Новый том получит каталог с владельцем node, чтобы SQLite могла записывать БД без root.
RUN mkdir -p /app/data && chown node:node /app/data
COPY --from=dependencies --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json server.js ./
COPY --chown=node:node backend/ ./backend/
# Приложение выполняется непривилегированным пользователем вместо root.
USER node
# EXPOSE описывает порт образа; публикация порта на компьютере задаётся отдельно в Compose.
EXPOSE 3002
# Проверяем HTTP-готовность API; это не замена тестам CRUD и сохранности данных.
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Exec-форма запускает Node напрямую; приложение обрабатывает сигналы остановки и закрывает SQLite.
CMD ["node", "server.js"]
