# EVRAZ — независимая экспериментальная сборка

Основа: архив ветки integration от 27.11.2026 с исправлениями фронтенда (приоритеты скрыты, запросы содержат нейтральное значение 1). Это отдельная копия для обсуждения командой, не замена общего репозитория. История Git в исходном ZIP отсутствует.

## Запуск (Windows PowerShell)

Установить/запустить Docker Desktop. Открыть терминал в корне распакованного проекта. Если `.env` ещё нет:

```powershell
Copy-Item .env.example .env
```

Задать собственный локальный пароль PostgreSQL в `.env`. Затем:

```powershell
docker compose up --build -d
docker compose logs -f coke-app
```

Открыть http://localhost:5174. Интерфейс, API и Swagger доступны через один адрес: Swagger — http://localhost:5174/swagger-ui.html. Backend и PostgreSQL доступны только внутри Docker-сети.
Нажать «Алго» → «Лабораторный эксперимент» → выбрать 30, 60 или 120 мин → «Запустить эксперимент». Появятся две диаграммы, таблица и кнопка «Выгрузить CSV». Кнопка возврата открывает прежнее сравнение текущего состояния.

Остановка только эксперимента: `docker compose -f compose.experiment.yml down` (без `-v`, чтобы сохранить данные). Экспериментальная сборка запускается отдельно от основной через `compose.experiment.yml`. У стека имя проекта `evraz-lab` и отдельный том `lab_postgres_data`; на хост опубликованы frontend-порт 5174 и backend-порт 8081. Основная версия запускается отдельно командой `docker compose up --build -d`: frontend `http://localhost:5173`, backend `http://localhost:8080`; она использует другой том PostgreSQL (`postgres_data`). Эксперимент открывается на `http://localhost:5174` и использует `lab_postgres_data`.

## Методика

Новый POST `/api/v1/experiments/algorithms?failureMin=60` создаёт отдельный экземпляр Simulator с 69 печами, серийностью 9–2, seed 42 и отключёнными случайными отказами. На минуте 13 вводится тугой ход; на минуте 133 делается общий снимок, из которого каждый алгоритм начинает собственный независимый прогон на 1680 минут. Это сравнение после отказа, а не реакция на новый отказ во время рабочего прогона. Три длительности (30, 60, 120) — три детерминированных сценария. Рабочий симулятор, существующие планировщики и БД не изменяются этим эндпоинтом.

Сравниваются просрочки по своему плану и по единой исходной сетке k·Δt (порядок выдач фиксирован, пропусков нет). Суммарная задержка учитывает только состоявшиеся выдачи, поэтому отдельно показываем их количество. H1/H4 — две проверяемые группы ограничений, не полный валидатор всех технологических требований. Метрики не устанавливают универсально лучший алгоритм. При 60 мин B2 имеет 0 просрочек по своему плану, но 46 по исходному; B3 снижает СКО с 6,855358 до 4,914919 мин (28,3% по неокруглённым числам), однако увеличивает ожидание печей. При 120 мин у всех по одному нарушению проверяемых H1/H4. 

## Проверка

В `scripts/experiment/results.txt` сохранены результаты непосредственного выполнения Java-кода. В `simulator/src/test/.../AlgorithmExperimentTest.java` добавлены JUnit-проверки повторяемости, диапазонов, контрольного сценария и неправильной длительности. Запуск (JDK 21, доступ к Gradle/Maven):

```powershell
cd simulator
.\gradlew.bat test --tests "*AlgorithmExperimentTest"
```

Без Gradle можно скомпилировать все файлы чистого симулятора и smoke-проверку из корня проекта:

```powershell
$classes = Join-Path $env:TEMP "evraz-lab-classes"
New-Item -ItemType Directory -Force $classes | Out-Null
$java = @(Get-ChildItem simulator/src/main/java -Recurse -Filter *.java | ForEach-Object FullName)
javac -encoding UTF-8 -d $classes $java scripts/experiment/ExperimentSmoke.java
java -cp $classes ExperimentSmoke
```

Проверка HTTP после запуска Docker:

```powershell
$r = Invoke-RestMethod -Method Post -Uri 'http://localhost:5174/api/v1/experiments/algorithms?failureMin=60'
$r.data.rows | Format-Table code, discharges, ownLate, commonLate, intervalStdMin, ovenWaitMin, violations
```

Ожидается 138/138/137 выдач; 46/46/130 просрочек по общей сетке; 0 нарушений H1/H4 для сценария 60 мин. Повторить для 30/120 и проверить CSV. Проверка сохранения состояния: приостановить рабочий симулятор, получить GET `/api/v1/snapshot` до и после лабораторного запроса, убедиться, что модельное время, печи, машины не меняются. При работающем симуляторе его обычный ход времени продолжается.

Проверены компиляция чистого Java-движка, smoke-прогоны и синтаксис JS/JSX. Полная сборка Spring Boot/Vite, JUnit через Gradle, HTTP и визуальная проверка в браузере требуют локального запуска: Docker и зависимости в среде проверки недоступны.

## Приватный репозиторий

Создать пустой **Private** репозиторий на GitHub (например evraz-planning-lab), без README, .gitignore и лицензии. Публиковать код только с разрешения команды/правообладателя. В корне этой копии:

```powershell
git init -b main
git add .
git status --short
git diff --cached --stat
git check-ignore .env
git commit -m "Experimental EVRAZ planning comparison"
git remote add origin https://github.com/ВАШ_ЛОГИН/evraz-planning-lab.git
git push -u origin main
```

Перед коммитом проверить, что в списке нет .env, паролей, токенов, локальных дампов БД. .env уже исключён в .gitignore. GitHub попросит авторизацию обычным способом. Не вводить токены в чат. Репозиторий создаётся вручную; в общий integration ничего не отправляется. История команды в новой копии не воспроизводится (исходник — ZIP); позже переносить только изменения поверх свежей integration, не копировать весь архив поверх командной ветки.

## Изменения относительно исходного проекта

Ранее: `frontend/src/components/LeftPanel.jsx`, `TimeScale.jsx`, `frontend/src/api/client.js` — исключение выбора приоритетов, нейтральное значение 1. Серверная обработка приоритетов не удалялась.

Новые файлы: AlgorithmExperiment.java, AlgorithmExperimentController.java, AlgorithmExperimentTest.java, AlgorithmExperiment.jsx, docker-compose.yml, scripts/experiment/*, EXPERIMENT_README.md. Изменены лишь точки подключения: Modals.jsx и api/client.js. Существующие алгоритмы, Simulator.java, Metrics.java, миграции БД, рабочая аналитика и старый compose не изменены.
