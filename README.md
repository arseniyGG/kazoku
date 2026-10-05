# Kazoku

Сервис для создания и совместного редактирования семейного дерева.

## Структура проекта

- `frontend/` — Next.js-приложение.
- `backend/` — FastAPI API и PostgreSQL конфигурация для Docker.
- `Документация.md` — подробное описание приложения и запуска.

## Локальный запуск

Установите зависимости и запустите backend из `backend/`, затем frontend из `frontend/`:

```powershell
py -m venv ..\.venv
..\.venv\Scripts\python.exe -m pip install -r requirements.txt
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

```powershell
npm install
npm run dev
```

Frontend проксирует API и статические файлы на `http://localhost:8000`. Для другого адреса задайте переменную `API_PROXY_TARGET`.

## Безопасность и публикация

Репозиторий не содержит локальную базу, секреты и загруженные пользователями фотографии. Для запуска Docker скопируйте `backend/.env.example` в `backend/.env` и задайте собственные значения секретов. Не публикуйте файл `.env`.
