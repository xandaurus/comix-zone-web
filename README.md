# Comix Zone — автономная веб-версия

Самостоятельная браузерная версия **Comix Zone** (Sega Mega Drive, европейский PAL-релиз). Игра работает без эмулятора: логика, физика, панели комикса и звук собраны заново. Графика и сэмплы лежат в `public/assets/` и загружаются относительными путями, поэтому сборка открывается и локально, и на GitHub Pages вида `https://<user>.github.io/<repo>/`.

Сырой файл ROM (`.gen`) в репозиторий и в браузер не входит.

Лицензия MIT в файле `LICENSE` относится к исходному коду автономного движка. Персонажи, музыка и оригинальные материалы Comix Zone принадлежат правообладателям игры.

## Возможности

- Режим графики **Оригинал**: извлечённые спрайты, страницы комикса и звук Mega Drive, масштаб nearest-neighbor, холст 320×224.
- Режим графики **Современный**: те же ключи ассетов из `public/assets/modern/`. Титул, меню, логотип, экран SEGA и страницы эпизода 1 — фотореалистичные версии; звук берётся из `public/assets/modern/audio/`.
- Ограничитель частоты кадров **50 FPS** (как у PAL Mega Drive) и **60 FPS**. Симуляция всегда идёт с шагом 50 Гц, отрисовка интерполируется.
- Управление с клавиатуры и геймпада.
- Автономный запуск в браузере: после `npm run build` достаточно открыть содержимое `dist/`.

## Управление

Клавиатура:

- Стрелки / WASD — ходьба, присед, взгляд вверх; вниз у предмета — подобрать
- Двойное нажатие влево/вправо — бег
- J / Z — удар рукой
- K / X — удар ногой
- L / C / Пробел — прыжок
- I / Q — блок
- O / E — бумажный самолётик
- U / Shift — использовать предмет
- Enter — Start
- H / F1 — справка

Геймпад (стандартная раскладка браузера):

- Левый стик или крестовина — движение
- Кнопка 0 — удар рукой
- Кнопки 1 и 2 — удар ногой
- Кнопки 1 и 3 — прыжок
- Кнопка 4 — блок
- Кнопка 5 — предмет
- Кнопки 6 и 7 — бумажный самолётик
- Кнопка 9 — Start

## Локальный запуск

Нужны Node.js 20+ и npm.

```bash
npm install
npm run dev
```

Откройте адрес, который покажет Vite (обычно `http://localhost:5173`).

Проверка типов, сборка и локальный просмотр готовой сборки:

```bash
npx tsc --noEmit
npm run build
npm run preview
```

`npm run preview` поднимает уже собранный `dist/` (обычно `http://localhost:4173`).

## Структура папок

```text
comix-zone-web/
  .github/workflows/deploy-pages.yml   # сборка и публикация на GitHub Pages
  public/assets/original/              # оригинальная графика, кадры и звук
  public/assets/modern/                # современная графика
  public/assets/modern/audio/          # звук режима «Современный»
  src/                                 # движок игры на TypeScript
  tools/                               # скрипты извлечения ROM и упаковки атласов
  index.html
  package.json
  package-lock.json
  tsconfig.json
  vite.config.ts
  README.md
  LICENSE
```

- `public/assets/original/` — спрайты, страницы, манифест и WAV-файлы оригинального режима.
- `public/assets/modern/` — современная графика с теми же именами файлов.
- `public/assets/modern/audio/` — музыка и эффекты для режима «Современный».
- `src/` — игровой цикл, ввод, звук и отрисовка.
- `tools/` — повторное извлечение ресурсов из ROM и упаковка кадров в атласы. Для обычного запуска эти скрипты не нужны.

## Публикация на GitHub Pages

1. Создайте репозиторий на GitHub и загрузите содержимое папки `comix-zone-web/` (включая скрытые файлы `.github/`, `.gitignore`, `.gitattributes` и `.editorconfig`).
2. Убедитесь, что основная ветка называется `main`. Workflow в `.github/workflows/deploy-pages.yml` запускается при push в `main` и вручную через **Actions → Deploy GitHub Pages → Run workflow**.
3. Откройте **Settings → Pages** и в **Build and deployment** выберите источник **GitHub Actions**.
4. Дождитесь зелёного прогона workflow. Сайт появится по адресу `https://<user>.github.io/<repo>/`.

В `vite.config.ts` задано `base: './'`, поэтому скрипты, стили и файлы из `public/assets/` открываются и в корне домена, и во вложенном пути репозитория.

## Повторное извлечение ресурсов

Если у вас есть свой дамп европейского ROM, ресурсы можно собрать заново. Сам `.gen` в репозиторий не кладите.

```bash
python3 tools/extract_rom.py /path/to/comix_zone_eu.gen
python3 tools/extract_rom.py --pages-only /path/to/comix_zone_eu.gen
python3 tools/pack_atlases.py
```

Нужны Python 3, Pillow и unicorn. Скрипт пишет `public/assets/original/`, копирует звук в `public/assets/modern/audio/` и обновляет `modern-assets-manifest.json`.
