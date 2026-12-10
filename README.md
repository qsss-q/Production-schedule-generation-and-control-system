# EVRAZ — основная система и экспериментальная сборка

В проекте есть **два независимых Docker Compose-запуска**. Они используют один исходный код,
но разные конфигурации, порты и тома PostgreSQL. Их можно запускать по отдельности или одновременно.

## Первоначальная настройка

Нужен Docker Desktop. В корне проекта один раз создайте `.env`:

```powershell
Copy-Item .env.example .env
```

Откройте `.env` и задайте собственный `POSTGRES_PASSWORD`. Один и тот же пароль может использоваться
обоими локальными окружениями; базы данных при этом остаются разными.

## Основная версия

Запуск из корня проекта:

```powershell
docker compose up --build -d
```

- Frontend: http://localhost:5173
- Backend API: http://localhost:8080
- Swagger: http://localhost:8080/swagger-ui.html
- PostgreSQL: localhost:5432 (для локальной диагностики)

Остановка только основной версии:

```powershell
docker compose down
```

Основная версия использует том `postgres_data`.

## Экспериментальная версия

Запуск из того же корня проекта, но с явным указанием отдельного Compose-файла:

```powershell
docker compose -f compose.experiment.yml up --build -d
```

- Frontend: http://localhost:5174
- Backend API: http://localhost:8081
- Swagger: http://localhost:5174/swagger-ui.html
- PostgreSQL: доступна только внутри Docker-сети эксперимента

Остановка только эксперимента:

```powershell
docker compose -f compose.experiment.yml down
```

Эксперимент использует отдельный том `lab_postgres_data`.

## Важные правила изоляции

- Не запускайте эксперимент командой `docker compose up`: без `-f compose.experiment.yml` она запускает основную версию.
- Не запускайте основную версию командой с `-f compose.experiment.yml`.
- Для одновременной работы запускайте каждый стек своей командой в отдельном терминале.
- Не используйте `down -v`: ключ `-v` удаляет том БД соответствующего окружения.
- Не подключайте оба backend к одной базе данных.
- Frontend-код общий для двух сборок, поэтому изменения интерфейса в исходниках попадут в обе версии после пересборки. Состояние и данные БД у запусков раздельные.

## Cloudflare tunnel для основной версии

Туннель основной версии можно включить явно:

```powershell
docker compose --profile tunnel up --build -d
docker compose logs tunnel
```

Не публикуйте туннель без необходимости: API проекта не имеет полноценной авторизации.

## Сборка и тесты

```powershell
.\gradlew.bat test
.\gradlew.bat bootJar
```

Для отдельного тестирования симулятора:

```powershell
cd simulator
.\gradlew.bat test
```

Интеграционные тесты PostgreSQL используют Testcontainers и требуют Docker.
