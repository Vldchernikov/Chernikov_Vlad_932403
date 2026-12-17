# Готовый Nginx-образ работает без root и слушает 8080; digest фиксирует версию содержимого образа.
FROM nginxinc/nginx-unprivileged:stable-alpine@sha256:f5116ed4606f3eb015dd4a8e28cb9b351476dc0ad4bc6e9f93b19cec130cdf03
# Конфигурация задаёт маршруты: /api/ отправляется backend, остальные адреса обслуживаются как статика.
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
# HTML/CSS/JS помещаем в каталог Nginx; JavaScript интерфейса затем выполняется в браузере.
COPY frontend/ /usr/share/nginx/html/
EXPOSE 8080
# Проверяем доступность самого Nginx по локальному адресу /health.
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:8080/health || exit 1
