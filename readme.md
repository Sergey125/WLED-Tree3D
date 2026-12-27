# WLED-Tree3D

🇷🇺 **Русский** · 🇬🇧 **[English](#wled-tree3d-english)**

Универсальная прошивка на базе **WLED 16** для **3D-картированных новогодних ёлок** (и любых объёмных гирлянд) с определением 3D-координат каждого светодиода по камере, хранением карты в памяти контроллера, **25 встроенными автономными 3D-эффектами**, встроенным редактором рисования и GIF-анимаций, живой **3D-светомузыкой** и верифицированным **OTA-автообновлением** прямо из веб-интерфейса.

- **Онлайн-прошивальщик (Web Flasher по USB из браузера Chrome/Edge):** https://sergey125.github.io/WLED-Tree3D/flash.html
- **Встроенный интерфейс на контроллере:** `http://<IP-контроллера>/tree` (кнопка **Ёлка 3D / Tree 3D** в верхней панели WLED)
- **HTTPS-студия (живая камера и микрофон):** https://sergey125.github.io/WLED-Tree3D/
- **Готовые прошивки:** [GitHub Releases](https://github.com/Sergey125/WLED-Tree3D/releases/latest)

---

## Содержание

1. [Возможности](#возможности)
2. [Поддерживаемые платы](#поддерживаемые-платы)
3. [Подключение гирлянды и выбор пинов](#подключение-гирлянды-и-выбор-пинов)
4. [Установка и прошивка](#установка-и-прошивка)
5. [Пошаговая инструкция: 3D-сканирование ёлки камерой](#пошаговая-инструкция-3d-сканирование-ёлки-камерой)
6. [25 встроенных автономных 3D-эффектов](#25-встроенных-автономных-3d-эффектов)
7. [Живая 3D-светомузыка](#живая-3d-светомузыка)
8. [Автообновление прошивки (OTA)](#автообновление-прошивки-ota)
9. [HTTP / WebSocket API и формат карты TR3D](#http--websocket-api-и-формат-карты-tr3d)
10. [Сборка и тесты из исходников](#сборка-и-тесты-из-исходников)
11. [Лицензия](#лицензия)

---

## Возможности

- **Специализированная прошивка для 3D-ёлки без балласта плоских 2D-матриц** — режим «Ёлочка 3D» активен всегда без лишних переключателей, вырезаны ~55 эффектов плоских 2D-матриц и движок 2D-панелей (существенная экономия Flash и RAM на ESP8266 и ESP32). При этом полностью сохранены 25 пространственных 3D-эффектов (с автоподстройкой под плотность и форму ёлки), классические 1D-эффекты WLED, пресеты, плейлисты, Home Assistant (с mDNS), E1.31 / Art-Net / DDP и русская/английская локализация (`/ru.js`).
- **Не зависит от порядка намотки и плотности гирлянды** — гирлянду можно намотать по кругу 360°, зигзагом/матрицей только спереди или набросать хаотично: сканер определяет 3D-координаты `(x, y, z)` каждого диода, а прошивка сама распознаёт **тип намотки** (`Круговая 360°` или `Фронтальная матрица`) и **плотность диодов** (автоподстройка масштаба всех 25 3D-эффектов и бегущей строки — работает чётко даже на редких гирляндах ~100 LED с шагом 10 см).
- **Автономная работа без ПК и телефона** — откалиброванная 3D-карта сохраняется во встроенной файловой системе контроллера (`/tree3d.bin`, компактный формат `TR3D`: 20 байт заголовок + 8 байт на LED; до **2048 LED** на ESP32 и до **512 LED** на ESP8266). До калибровки автоматически используется спиральный 3D-конус по умолчанию.
- **Веб-интерфейс `/tree` в нативном стиле WLED**:
  - **3D Карта** — компактный мастер **«Быстрый старт ёлки»** (4 шага для первого запуска, скрывается после настройки), цветной индикатор качества калибровки (`Отлично / Хорошо / Нужен доскан`) и типа намотки, живая диагностика **«Показать пропущенные»** (зелёные — измерено, жёлтые — расчётные, красные — пропущено), вращаемая 3D-модель, запуск всех 25 3D-эффектов, встроенный редактор текста (цвет букв и фона, быстрые чипы `С Новым Годом!`, `2027`, `🕒 Часы`, `📅 Дата` и сохранение **«★ В пресет»** в 1 клик), **визуальный конструктор 3D + WLED плейлиста** (выбор галочками из всех 24 3D-эффектов + 164 стандартных эффектов WLED и 72 палитр, длительность на каждый эффект, порядок `▲`/`▼` или `🔀 Вперемешку`, предпросмотр `▶` и автозапуск при включении), автонастройка лицевой стороны и зеркальности по 1 фото, **автоматическая история калибровок и откат в 1 клик** (`⭐ Лучшая` + 4 последних архива прямо во Flash контроллера) и импорт/экспорт `map.json`.
  - **Рисовать** (`/tree#draw`) — редактор рисования прямо на развёртке ёлки (`24×16`) с **умной кистью и магнитным прилипанием к ближайшим диодам**, **живым выводом на реальную ёлку** по WebSocket (`0x54`), отменой `↶ Отменить` (20 шагов), 4 готовыми шаблонами (⭐ Звезда, ❤️ Сердце, ❄️ Снежинка, 😊 Смайл), многокадровой GIF-анимацией, сохранением **«★ В пресет»** во Flash, **менеджером сохранённых GIF на плате** (запуск и удаление прямо из редактора) и встроенным **PixelForge** (`/pixelforge.htm`).
  - **Сканер** — дневной онлайн-сканер с живой HTTPS-камеры без загрузки видеофайлов (автостабилизация дрожания рук до ±44 px, детектор изолированных ярких точек с защитой от окон, светлых стен, размытых бликов и Z-выбросов от ёлочных игрушек, поддержка узкого угла обхода `16°+` для ёлок в углу, компенсация мерцания ламп 50 Гц и автоэкспозиции, автоматическое определение макушки, высоты ёлки, шага диодов и порядка цветов каждого выхода + резервный декодер видеофайла).
  - **Музыка** — 8 пространственных 3D-эффектов светомузыки с микрофона или локального аудиофайла по бинарному WebSocket-протоколу (`0x54`).
  - **Инфо / OTA** — диагностика контроллера, защита PIN-кодом и переходы к автообновлению `/update` и настройкам.

---

## Поддерживаемые платы

| Плата / семейство | Рекомендуемый файл релиза | Макс. LED в 3D-карте | Примечание |
| --- | --- | ---: | --- |
| **ESP32-C3 Super Mini / Zero** | `WLED_x.y.z_ESP32-C3_tree3d.bin` | 2048 | Облегчённая сборка, `LOLIN_WIFI_FIX`, USB CDC, пин по умолч. `GPIO 10` |
| **ESP32-C3 (полная)** | `WLED_x.y.z_ESP32-C3.bin` / `..._ESP32-C3-QIO.bin` | 2048 | Полный набор служб + AudioReactive |
| **ESP32 (DevKit / WROOM / WROVER / ETH)** | `WLED_x.y.z_ESP32.bin` / `..._WROVER.bin` / `..._Ethernet.bin` | 2048 | Универсальная сборка ESP32 |
| **ESP32-S2 (Lolin S2 Mini)** | `WLED_x.y.z_ESP32-S2.bin` | 2048 | USB CDC |
| **ESP32-S3 (4МБ / 8МБ / 16МБ)** | `WLED_x.y.z_ESP32-S3_*.bin` | 2048 | QSPI / OPI PSRAM |
| **ESP8266 4МБ (NodeMCU / Wemos D1)** | `WLED_x.y.z_ESP8266_160_tree3d.bin` | 512 | Облегчённая 160 МГц с увеличенным запасом RAM |
| **ESP8266 4МБ / 2МБ (полная)** | `WLED_x.y.z_ESP8266*.bin` / `WLED_x.y.z_ESP02*.bin.gz` | 512 | Для 2 МБ OTA автоматически выбирает `.bin.gz` |

> **Важно:** платы без аппаратного Wi-Fi (например, **ESP32-H2** — только BLE / Zigbee / Thread) не поддерживаются WLED.

---

## Подключение гирлянды и выбор пинов

- **Общая земля (`GND`)** между блоком питания гирлянды и платой ESP обязательна.
- Рекомендуется поставить резистор `330–470 Ом` последовательно на линию `DATA` и конденсатор `470–1000 мкФ` по питанию `5V`.
- Не питайте длинную гирлянду (> 20–30 LED) напрямую от USB-порта компьютера — используйте отдельный БП `5V` (или `12V` для 12-вольтовых лент).

**Рекомендуемые «чистые» пины DATA:**
- **ESP32-C3 Super Mini / Zero:** `GPIO 10` (по умолчанию в `esp32c3_tree3d`), а также `GPIO 4, 3, 5, 6, 7`. Избегайте `GPIO 8` (встроенный LED), `GPIO 9` (кнопка BOOT) и `GPIO 18/19` (USB). `GPIO 20` допустим при отключённом Serial/Adalight, но на старте возможен короткий импульс.
- **ESP32 (WROOM / DevKit):** `GPIO 16, 4, 2, 13, 14`.
- **ESP8266 (NodeMCU / Wemos D1 Mini):** `GPIO 2` (`D4`), `GPIO 1` (`TX`) или `GPIO 3` (`RX`).

### Подключение нескольких лент на разные пины
WLED-Tree3D поддерживает подключение нескольких адресных гирлянд к разным GPIO одной платы — все ленты объединяются в единую сквозную нумерацию (`0 … сумма всех LED`), и 3D-сканер, карта, все 25 3D-эффектов, текст, «Рисовать 3D» и GIF работают с ними как с одной общей ёлкой (суммарно до **2048 LED** на ESP32/C3/S2/S3 и до **512 LED** на ESP8266):

- **ESP32-C3:** до **2** независимых пинов (2 аппаратных канала RMT, например `GPIO 10` + `GPIO 4`).
- **ESP8266:** до **3** пинов (комфортнее 1–2: `GPIO 2`, `GPIO 1`, `GPIO 3`).
- **ESP32 (WROOM / DevKit):** до **8** независимых пинов (RMT) — можно вешать 3, 4, 5…8 лент на разные GPIO.
- **ESP32-S2 / ESP32-S3:** до **4** пинов RMT (+ до 8 параллельных I2S/LCD).

**Если нужно подключить 3, 4 и больше гирлянд:**
- **Самый простой способ (работает и на ESP32-C3):** соединяйте гирлянды **последовательно цепочкой** (`DOUT → DIN`) с подводом отдельного питания `5V + GND` к началу каждой ленты. Например, на **ESP32-C3** можно подключить по 2–3 ленты цепочкой на `GPIO 10` и ещё 2–3 ленты цепочкой на `GPIO 4` (= **4–6 лент** на одной плате, до ~600–800 LED на пин без просадки FPS, всего до **2048 LED** в 3D-карте).
- **Если хотите именно 3–8 отдельных пинов** (например, у гирлянд нет выхода `DOUT` на конце, как у многих «росинок»/капельных гирлянд): берите **ESP32 (WROOM / DevKit)** — до **8 пинов**, или **ESP32-S3** — до **4 пинов RMT** (до 8–10 с I2S/LCD).
- **Две платы по Wi-Fi (DDP):** на главной плате в `/settings/leds` можно добавить виртуальный выход **`DDP RGB (network)`** с IP второй платы — тогда обе платы будут работать как одна 3D-ёлка.

**Как настроить:**
1. В **Настройки → Настройки LED** (`/settings/leds`) нажмите **`+`** и добавьте каждую ленту (её `GPIO`, длину и порядок цветов).
2. Оставьте опцию **«Создавать сегмент для каждого выхода»** выключенной, чтобы все ленты работали в одном общем 3D-сегменте.
3. Подайте питание `5V` на ленты от блока питания с обязательной **общей землёй (`GND`)** с контроллером и выполните 3D-сканирование — сканер определит координаты диодов сразу на всех подключённых лентах.
4. **Автонастройка порядка цветов для каждой ленты:** если у подключённых гирлянд разный порядок цветов (на разных пинах **и даже в одной цепочке `DOUT → DIN`**), после сканирования программа сама определит реальный порядок для каждого выхода и каждого участка цепочки (`ColorOrderMap`), покажет список изменений по GPIO/диапазонам и попросит подтверждение перед сохранением.

---

## Установка и прошивка

### Способ 1 (самый простой): Онлайн-прошивальщик в браузере (Web Flasher)

Ничего устанавливать на компьютер не нужно — достаточно подключить плату по USB-кабелю (с передачей данных) и открыть страницу в **Google Chrome**, **Microsoft Edge** или **Opera**:

1. Откройте **[Онлайн-прошивальщик WLED-Tree3D](https://sergey125.github.io/WLED-Tree3D/flash.html)** (`https://sergey125.github.io/WLED-Tree3D/flash.html`).
2. Выберите вашу плату (например, **ESP32-C3 Super Mini — облегчённая Tree3D** или **ESP8266 4 МБ — облегчённая 160 МГц Tree3D**).
3. Нажмите **«Установить WLED-Tree3D по USB»**, выберите COM/USB-порт платы и дождитесь окончания прошивки (загрузчик, таблица разделов и актуальный релиз прошиваются автоматически).
   - *Для ESP32-C3 Super Mini / ESP32-S2 / ESP32-S3:* если плата не видна или не стартует прошивка, зажмите **BOOT**, нажмите и отпустите **RST** (или подключите USB с зажатой **BOOT**), затем отпустите **BOOT** и запустите установку.
4. Также можно прошить базовый WLED через [install.wled.me](https://install.wled.me/), подключиться к Wi-Fi и загрузить `.bin` из [Releases](https://github.com/Sergey125/WLED-Tree3D/releases/latest) через `http://<IP>/update` (или напрямую через универсальный онлайн-прошивальщик [esp.huhn.me](https://esp.huhn.me/) / [web.esphome.io](https://web.esphome.io/)).

### Способ 2: Обновление по Wi-Fi (OTA)
1. Если на плате уже стоит обычный WLED или прошлая версия WLED-Tree3D — откройте `http://<IP>/update`.
2. Для перехода с обычного WLED загрузите `.bin` для вашей платы из [Releases](https://github.com/Sergey125/WLED-Tree3D/releases/latest) (при первой смене прошивки может потребоваться отметить *«Игнорировать проверку прошивки»*).
3. Все дальнейшие обновления `WLED-Tree3D` ставятся **в 1 клик** кнопкой **«Автообновление»** (с автоматической проверкой SHA-256).

### Способ 3: Первичная прошивка по USB из терминала (`PlatformIO` / `esptool.py`)

**ESP32-C3 / ESP32 / ESP32-S2 / ESP32-S3** (PlatformIO автоматически запишет bootloader + таблицу разделов + прошивку):
```bash
pio run -e esp32c3_tree3d -t upload --upload-port /dev/cu.usbmodem14101
```

**ESP8266:**
```bash
esptool.py --port /dev/ttyUSB0 write_flash 0x0 WLED_1.2.15_ESP8266_160_tree3d.bin
```

### Первичная настройка и подключение к Home Assistant
1. Если Wi-Fi ещё не настроен — подключитесь к точке доступа **`WLED-AP`** (пароль `wled1234`), откройте `http://4.3.2.1` и введите данные домашнего Wi-Fi.
2. Перейдите в **Настройки → Настройки LED** (`/settings/leds`):
   - Укажите **GPIO** (для `ESP32-C3_tree3d` по умолчанию уже стоит `GPIO 10`), **Длину** (точное количество светодиодов гирлянды, например `100` или `200`) и порядок цветов (`RGB` / `GRB`). При использовании нескольких гирлянд на разных пинах добавьте их кнопкой **`+`** (см. раздел выше).
   - При необходимости включите **«Обновлять при выключении» (Off Refresh)** и ограничение тока БП.
   - Нажмите **Сохранить**.
3. **Защита PIN-кодом (по желанию):** в **Настройки → Безопасность и обновления** (`/settings/sec`) задайте 4-значный PIN — он защитит настройки, OTA-обновления, сканер и перезапись 3D-карты.
4. **Home Assistant:** благодаря встроенному mDNS и полному JSON/WebSocket API WLED, Home Assistant находит **WLED-Tree3D** автоматически (либо добавьте вручную через *Настройки → Устройства и службы → Добавить интеграцию → WLED*, указав IP платы). Все 25 3D-эффектов, пресеты и плейлисты сразу доступны в Home Assistant.

---

## Пошаговая инструкция: 3D-сканирование ёлки камерой

> Все 25 3D-эффектов работают **сразу после прошивки** (по конусу по умолчанию). Сканирование нужно, чтобы эффекты и надписи точно легли на реальное расположение каждого диода.

### Шаг 1. Запустите онлайн-сканер (живая камера без загрузки видео!)
- В верхней панели WLED нажмите **Ёлка 3D / Tree 3D** (`/tree`) → вкладка **Сканер**.
- Нажмите большую зелёную кнопку **«Запустить онлайн-сканер (живая камера)»**:
  1. Контроллер включит автономный **белый световой маяк** (работает при **любом** порядке цветов гирлянды `RGB` / `GRB` / `BRG`!).
  2. Телефон автоматически откроет живую камеру в HTTPS-студии ([`sergey125.github.io/WLED-Tree3D/#scan`](https://sergey125.github.io/WLED-Tree3D/#scan)) — **без выбора видеофайлов и без ручных флагов браузера**.
  3. Наведите телефон вертикально на ёлку (**верх экрана = макушка**, отмечать вручную не нужно — при желании можно скорректировать двумя нажатиями) и нажмите **«Захватить ракурс (~6 сек)»** — камера сама поймает белый старт маяка и распознает все видимые диоды в реальном времени.
  4. Обойдите ёлку на ~90° и повторите:
     - если гирлянда обмотана **вокруг всей ёлки (360°)** — снимите **3–4 стороны**;
     - если гирлянда уложена **только спереди (как матрица/зигзаг)** — достаточно **2 ракурсов** чуть слева (~−35°) и чуть справа (~+35°).
- *Резерв:* внизу вкладки «Сканер» также сохранён декодер из готового видеофайла (с теми же белыми метками и автомакушкой).

### Шаг 2. Соберите, сохраните и выберите «перед» ёлки
1. Высоту ёлки, шаг диодов и метраж ленты **указывать не нужно** — программа автоматически определяет геометрию и шаг светодиодов прямо по кадрам с камеры (включая разрывы между несколькими лентами на разных пинах). Оставьте включённой галочку **«Интерполировать пропуски»**.
2. Нажмите **«Собрать 3D-карту и сохранить в WLED»** — браузер соберёт 3D-координаты, упакует компактную карту `TR3D` и автоматически вернёт её прямо в ваш контроллер (`/tree3d.bin`) без проблем Mixed Content!
3. **Авто-калибровка порядка цветов (`RGB` / `GRB` / `BRG` и др.) — отдельно для каждой гирлянды:** во время сканирования маяк автоматически проверяет красный и зелёный каналы по координатам каждого диода. Если у одной или нескольких лент (на разных GPIO или даже в цепочке `DOUT → DIN`) в настройках указан неверный порядок цветов, после сохранения карты контроллер **покажет список изменений по каждому выходу/участку** и предложит исправить всё в 1 клик (без перезагрузки).
4. **Автонастройка лицевой стороны и зеркальности (в 1 фото или ползунком):** на вкладке **3D Карта** в блоке **«Лицевая сторона и зеркальность»**:
   - Нажмите **«📷 Авто по фото (лицо + зеркало)»** — контроллер на 45 секунд зажжёт 3-цветный RGB-компас (Красный / Зелёный / Синий), сделайте **1 фото прямо спереди ёлки** (работает даже по обычному HTTP без HTTPS!), и программа сама вычислит **точный угол переда и зеркальность**!
   - Сразу после этого на **реальной ёлке** включится контрольная подсветка: **ЗЕЛЁНЫЙ слева · БЕЛАЯ вертикальная полоса по центру · КРАСНЫЙ справа** (сзади — тускло-синий). При желании подкрутите ползунок **«Перед (°)»** или кнопку **«⇄ Отразить зеркально»** и нажмите **«Сохранить перед»** — весь 3D-текст, GIF и эффекты сразу встанут ровно лицом в комнату и без зеркалирования.

> **Защита настроек PIN-кодом:** задайте 4-значный PIN в **Настройки → Безопасность и обновления** (`/settings/sec`). После этого доступ к настройкам (`/settings/*`), OTA-обновлению, сканеру и перезаписи 3D-карты будет защищён кодом (в `/tree` появится встроенная строка разблокировки PIN).

> **Чистый режим «только Ёлочка 3D» (без выбора 1D/2D режимов):** все функции WLED работают прямо на 3D-ёлку:
> - **Свой 3D-текст (русский/английский):** выберите `3D Бегущая строка` (`fx 236`) или `Бегущая строка` (`fx 122`) прямо на `/tree` — под сеткой эффектов откроется встроенный редактор с полем текста, цветом букв и фона, быстрыми чипами (`С Новым Годом!`, `2027`, `🕒 #HHMM`, `📅 #DATE`) и кнопкой **«★ В пресет»** (сохраняет надпись во Flash в 1 клик). Разрешение и масштаб шрифта автоматически подстраиваются под вашу ёлку (включая редкие гирлянды и фронтальные матрицы).
> - **Рисование на ёлке и свои 3D-GIF:** вкладка **«Рисовать»** (`/tree#draw`) позволяет рисовать прямо на ёлке в реальном времени (есть `↶ Отменить` на 20 шагов, 4 готовых шаблона, многокадровые GIF, автосохранение **«★ В пресет»** и менеджер сохранённых GIF на плате), а **PixelForge** (`/pixelforge.htm`) загружает любые готовые `.gif`/`.png`/`.jpg` — эффект `Изображение (GIF)` (`fx 53`) проецирует их на 3D-координаты ёлки.
> - **Контроль качества, история калибровок и откат в 1 клик:** на вкладке **3D Карта** отображается бейдж качества (`Отлично / Хорошо / Нужен доскан`) и тип намотки, кнопка **«Показать пропущенные»** подсвечивает на реальной ёлке измеренные (зелёные), расчётные (жёлтые) и пропущенные (красные) диоды, а блок **«⏪ История калибровок и откат»** автоматически сохраняет предыдущие калибровки (4 архива + защищённый слот **⭐ Лучшая**) прямо во Flash контроллера и предупреждает, если новый скан получился хуже прежнего. Совет: калибруйте ёлку **до** украшения игрушками и нажмите **«⭐ Закрепить текущую как лучшую»**.
> - **Конструктор 3D + WLED плейлиста:** прямо на вкладке **3D Карта** раскройте **«🎬 Конструктор 3D-плейлиста»** — выбирайте галочками любые 3D-эффекты и любые из **164 стандартных эффектов WLED** с **72 палитрами**, задавайте длительность (`3–600 с`) для каждого эффекта, порядок `▲`/`▼` или **🔀 Вперемешку (Shuffle)**, плавный переход и автозапуск при включении питания.
> - **3D-Просмотр (`Peek`):** штатная кнопка «Просмотр» в верхней панели WLED открывает вращаемую 3D-модель ёлки.

> Для сверхвысокой точности OpenCV Bundle Adjustment можно нажать **«Экспорт ракурсов JSON»**, обработать их скриптом `companion/reconstruct.py` на ПК и загрузить готовый `map.json` кнопкой **«Загрузить map.json»**.

---

## 25 встроенных автономных 3D-эффектов

Все эффекты доступны как в стандартном списке эффектов WLED (`fx 220–244`), так и быстрыми кнопками на странице `/tree`, сохраняются в пресетах и плейлистах WLED и поддерживают ползунки **Скорость** и **Интенсивность** (эффекты `240–244` дополнительно откалиброваны с широкими объёмными ореолами, чтобы выразительно читаться даже на редких гирляндах ~100 LED с шагом 10 см):

| ID | Название (EN) | Название (RU) | Описание |
| ---: | --- | --- | --- |
| 220 | `3D Spiral` | 3D Спираль | Объёмная вращающаяся спираль вокруг ёлки |
| 221 | `3D Wave` | 3D Волна | Горизонтальная световая волна по высоте |
| 222 | `3D Snowfall` | 3D Снегопад | Падающие 3D-снежинки со смещением по окружности |
| 223 | `3D Aurora` | 3D Северное сияние | Переливающиеся объёмные ленты сияния |
| 224 | `3D Color Stripes` | 3D Цветные полосы | Вращающиеся вертикальные цветные сектора |
| 225 | `3D Blue-Green` | 3D Сине-зелёный | Глубокие сине-изумрудные 3D-волны |
| 226 | `3D Candy Stripe` | 3D Карамельная спираль | Красно-белая новогодняя карамельная спираль |
| 227 | `3D Light Scissors` | 3D Световые ножницы | Встречные вращающиеся световые плоскости |
| 228 | `3D Floating Eclipse` | 3D Затмение | Движущаяся сфера с контрастным ореолом |
| 229 | `3D Breathing Crystal` | 3D Дышащий кристалл | Пульсирующее объёмное ядро и грани |
| 230 | `3D Color Clouds` | 3D Цветные облака | Плавные объёмные облака света |
| 231 | `3D Hourglass` | 3D Песочные часы | Пересыпание светового потока сверху вниз |
| 232 | `3D Moon & Comet` | 3D Луна и комета | Орбитальная комета с хвостом вокруг ёлки |
| 233 | `3D Frost Branches` | 3D Морозные ветви | Распространяющиеся морозные всполохи |
| 234 | `3D Fireflies` | 3D Светлячки | Блуждающие 3D-огоньки в объёме кроны |
| 235 | `3D Year 2027` | 3D Год 2027 | Вращающаяся объёмная надпись «2027» |
| 236 | `3D Marquee` | 3D Бегущая строка | Праздничная круговая бегущая лента |
| 237 | `3D Fireworks` | 3D Фейерверк | 3D-салюты со взлётом и сферическим разлётом |
| 238 | `3D Resonance` | 3D Резонанс | Многослойный объёмный световой пульс |
| 239 | `3D Map Test` | 3D Тест карты | Проверка калибровки: плоскости X (красный), Y (зелёный), Z (синий) |
| 240 | `3D Baubles` | 3D Ёлочные шары | Хвойный зелёный фон, 8 крупных светящихся 3D-шаров и золотая звезда на макушке |
| 241 | `3D Snow Drift` | 3D Сугроб и вьюга | Крупные 3D-снежинки + нарастающий снизу сугроб и золотое стряхивание |
| 242 | `3D Frost & Thaw` | 3D Замерзание | Волна морозного инея снизу вверх и тёплая золотая оттепель сверху вниз |
| 243 | `3D Cozy Fireplace` | 3D Камин | Объёмное 3D-пламя с горячим ядром и улетающими вверх угольками-искрами |
| 244 | `3D Winter Storm` | 3D Зимняя молния | Грозовое ночное небо и объёмные 3D-разряды молнии с двойной вспышкой |

---

## Живая 3D-светомузыка

На вкладке **Музыка** (`/tree#music`) доступны 8 3D-эффектов, реагирующих на бас, середину, верх и бит в реальном времени:
`Кольца`, `Спектр`, `Искры`, `Волны частот`, `Полосы бита`, `Синие вспышки`, `Красный дождь`, `Огонь музыки`.

- **Аудиофайл (MP3/WAV/OGG):** работает **даже на обычном `http://<IP>/tree` без HTTPS**.
- **Микрофон:** работает на HTTPS-студии или при разрешённом origin в Chrome.
- Кадры передаются напрямую на контроллер по бинарному WebSocket (`0x54`) с частотой ~28 FPS; после нажатия **«Стоп»** контроллер автоматически возвращается к встроенному эффекту.

---

## Автообновление прошивки (OTA)

1. Откройте **Настройки → Безопасность и обновления → Обновление прошивки** (`/update`) или нажмите **«Автообновление OTA»** на вкладке **Инфо / OTA** в `/tree`.
2. Страница автоматически проверяет последний стабильный релиз в `Sergey125/WLED-Tree3D` (формат тега `vX.Y.Z`), подбирает файл ровно под вашу плату и вариант (`release + release_suffix`), проверяет **SHA-256** и размер файла перед прошивкой.
3. Ваши настройки Wi-Fi, пин ленты, пресеты и 3D-карта `/tree3d.bin` сохраняются при обновлении.
4. Зеркало прошивок в ветке `ota-firmware` поддерживается компактным — Release CI автоматически удаляет устаревшие версии бинарников.

---

## HTTP / WebSocket API и формат карты TR3D

- `GET /tree` — встроенный веб-интерфейс WLED-Tree3D.
- `GET /api/tree3d/info` — статус 3D-карты, число LED, тип намотки (`flatMode`), лимит платы, ID первого 3D-эффекта.
- `GET /api/tree3d/map` — потоковая выдача текущей 3D-карты в формате JSON (`map.json`, O(1) RAM).
- `POST /api/tree3d/map` — загрузка компактной бинарной карты `TR3D` (атомарное сохранение в `/tree3d.bin`).
- `DELETE /api/tree3d/map` — архивация текущей карты в историю отката, удаление `/tree3d.bin` и возврат к конусу по умолчанию.
- `GET /api/tree3d/history` и `POST /api/tree3d/history?op=restore|pin|delete&slot=best|b1..b4` — список сохранённых калибровок во Flash (`⭐ best` + 4 последних архива), откат в 1 клик, закрепление текущей карты как лучшей и удаление слотов.
- `POST /api/tree3d/scan?op=all|single|mask|seq|compass|off|release&...` — управление диодами, белым оптическим маяком и 3-цветным RGB-компасом во время сканирования и калибровки переда.
- `GET /api/tree3d/colororder?ranges=start-len:RG,...` и `POST /api/tree3d/colororder?buses=idx:ord,...&com=start-len:ord,...&setCom=1` — индивидуальное определение и подтверждённое сохранение порядка цветов для каждого выхода (GPIO) и участков цепочек (`ColorOrderMap`).
- `WS /ws` (binary frame, byte `0` = `0x54` `'T'`) — `[0x54, startHi | (flush ? 0x80 : 0), startLo, R0, G0, B0, ...]` для потоковой передачи кадров.

---

## Сборка и тесты из исходников

```bash
npm ci
npm run build
npm test -- --test-concurrency=1
c++ -std=c++17 -O2 -Wall -Wextra -fsanitize=undefined,float-divide-by-zero -fno-sanitize-recover=all tools/test-tree3d.cpp -o /tmp/test-tree3d -lm && /tmp/test-tree3d
pio run -e esp32c3_tree3d -e nodemcuv2_160_tree3d -e esp32dev
```

Исходные вспомогательные инструменты (`scan.py`, `reconstruct.py`, `effects.py`, Android-приложение) сохранены в [`companion/`](companion/).

---

## Лицензия

Проект **WLED-Tree3D** является форком [WLED](https://github.com/wled/WLED) и распространяется на условиях лицензии **European Union Public Licence v. 1.2 (EUPL-1.2)** — полный текст приведён в файле [`LICENSE`](LICENSE).

- Вы можете свободно использовать, модифицировать и распространять прошивку и исходный код при условии сохранения уведомлений об авторских правах и открытия исходного кода производных работ под лицензией EUPL-1.2 (или совместимой лицензией из приложения к EUPL-1.2).
- Программное обеспечение предоставляется «как есть» (**AS IS**), без каких-либо гарантий; авторы не несут ответственности за возможный ущерб оборудованию при использовании прошивки.

---

# WLED-Tree3D (English)

🇷🇺 **[Русский](#wled-tree3d)** · 🇬🇧 **English**

Universal **WLED 16** firmware dedicated to **3D-mapped Christmas trees** (and any volumetric LED garlands) featuring live camera 3D LED scanning, on-device 3D map storage, **25 built-in standalone 3D spatial effects**, an interactive Draw 3D & GIF editor, live **3D audio-reactive music mode**, and SHA-256 verified **OTA auto-updates** right from the web UI.

- **Web Flasher (USB install from Chrome/Edge):** https://sergey125.github.io/WLED-Tree3D/flash.html
- **Built-in controller UI:** `http://<controller-IP>/tree` (**Tree 3D** button in the WLED top bar)
- **HTTPS Studio (live camera & microphone):** https://sergey125.github.io/WLED-Tree3D/
- **Prebuilt firmware binaries:** [GitHub Releases](https://github.com/Sergey125/WLED-Tree3D/releases/latest)

---

## Table of Contents

1. [Features](#features)
2. [Supported Boards](#supported-boards)
3. [Wiring and Pin Selection](#wiring-and-pin-selection)
4. [Installation and Flashing](#installation-and-flashing)
5. [Step-by-Step Guide: 3D Camera Scanning](#step-by-step-guide-3d-camera-scanning)
6. [25 Built-In Standalone 3D Effects](#25-built-in-standalone-3d-effects)
7. [Live 3D Music Mode](#live-3d-music-mode)
8. [OTA Auto-Updates](#ota-auto-updates)
9. [HTTP / WebSocket API and TR3D Map Format](#http--websocket-api-and-tr3d-map-format)
10. [Building and Testing from Source](#building-and-testing-from-source)
11. [License](#license)

---

## Features

- **Dedicated 3D Christmas Tree firmware without flat 2D matrix bloat** — Tree 3D mode is always active with no extra mode toggles; ~55 flat 2D matrix effects and the 2D panel engine are stripped out for major Flash and RAM savings on ESP8266 and ESP32. All 25 spatial 3D effects (auto-scaled to your tree's density and wrap shape), classic 1D WLED effects, presets, playlists, Home Assistant (with mDNS), E1.31 / Art-Net / DDP, and Russian/English UI localization (`/ru.js`) are fully preserved.
- **Wrap-agnostic and density-adaptive** — wrap your lights 360° around the tree, zigzag as a front-only matrix, or drape them randomly: the scanner finds each LED's individual 3D coordinates `(x, y, z)`, while the firmware automatically detects the **wrap geometry** (`360° wrap` vs `Front matrix`) and **LED density** (automatically scaling all 25 3D effects and scrolling text so they look sharp even on sparse ~100 LED / 10 cm garlands).
- **100% standalone operation without a PC or phone** — the calibrated 3D map lives in the controller's filesystem (`/tree3d.bin`, compact `TR3D` binary format: 20-byte header + 8 bytes/LED; up to **2048 LEDs** on ESP32 and **512 LEDs** on ESP8266). Before calibration, a spiral 3D cone fallback is used automatically.
- **Native WLED-styled `/tree` web interface**:
  - **3D Map** — compact **Quick Tree Setup** 4-step wizard (auto-hides once complete), color-coded calibration quality badge (`Excellent / Good / Rescan suggested`) & wrap mode, live **Highlight Missing LEDs** diagnostic on the real tree (green = measured, amber = interpolated, red = missing), rotatable 3D preview, all 25 3D effects, inline text editor (letter & background colors, quick chips `Happy New Year!`, `2027`, `🕒 Clock`, `📅 Date`, and 1-tap **★ Save Preset**), **interactive 3D + WLED Playlist Builder** (checkbox selection across all 24 creative 3D effects + 164 standard WLED effects and 72 palettes, per-effect duration, `▲/▼` ordering or `🔀 Shuffle`, live `▶` preview, and auto-start on boot), 1-photo front & mirror auto-alignment, **automatic Calibration History & 1-click Rollback** (`⭐ Best` + 4 recent backups stored right on controller Flash), and `map.json` import/export.
  - **Draw** (`/tree#draw`) — paint directly onto the tree (`24×16` canvas) with a **smart magnetic-snapping brush**, **live WebSocket preview (`0x54`) on the physical tree**, 20-step **↶ Undo**, 4 ready-made templates (⭐ Star, ❤️ Heart, ❄️ Snowflake, 😊 Smile), multi-frame GIF animations, 1-tap **★ Save Preset**, a **Saved GIF Manager** (play/delete files on Flash), plus built-in **PixelForge** (`/pixelforge.htm`).
  - **Scanner** — daylight-resilient live HTTPS camera scanner with zero video uploads (automatic ±44 px handheld 2D stabilization, isolated bright-dot beacon lock with diffuse ornament-glow & wire Z-spike rejection, narrow `16°+` corner-tree baseline support, 50/60 Hz flicker & auto-exposure cancellation, automatic top/base, tree height, LED spacing & per-strip RGB order calibration + fallback video decoder).
  - **Music** — 8 spatial 3D audio-reactive effects driven from microphone or local audio file over binary WebSocket (`0x54`).
  - **Info / OTA** — controller diagnostics, 4-digit PIN lock, and quick links to `/update` and WLED settings.

---

## Supported Boards

| Board / Family | Recommended Release File | Max 3D Map LEDs | Notes |
| --- | --- | ---: | --- |
| **ESP32-C3 Super Mini / Zero** | `WLED_x.y.z_ESP32-C3_tree3d.bin` | 2048 | Lightweight build, `LOLIN_WIFI_FIX`, USB CDC, default pin `GPIO 10` |
| **ESP32-C3 (full)** | `WLED_x.y.z_ESP32-C3.bin` / `..._ESP32-C3-QIO.bin` | 2048 | Full services + AudioReactive |
| **ESP32 (DevKit / WROOM / WROVER / ETH)** | `WLED_x.y.z_ESP32.bin` / `..._WROVER.bin` / `..._Ethernet.bin` | 2048 | Universal ESP32 build |
| **ESP32-S2 (Lolin S2 Mini)** | `WLED_x.y.z_ESP32-S2.bin` | 2048 | USB CDC |
| **ESP32-S3 (4MB / 8MB / 16MB)** | `WLED_x.y.z_ESP32-S3_*.bin` | 2048 | QSPI / OPI PSRAM |
| **ESP8266 4MB (NodeMCU / Wemos D1)** | `WLED_x.y.z_ESP8266_160_tree3d.bin` | 512 | Lightweight 160 MHz build with extra RAM headroom |
| **ESP8266 4MB / 2MB (full)** | `WLED_x.y.z_ESP8266*.bin` / `WLED_x.y.z_ESP02*.bin.gz` | 512 | 2 MB OTA automatically selects `.bin.gz` |

> **Note:** chips without Wi-Fi hardware (such as **ESP32-H2** — BLE / Zigbee / Thread only) are not supported by WLED.

---

## Wiring and Pin Selection

- A **common ground (`GND`)** between the LED power supply and the ESP board is mandatory.
- A `330–470 Ω` inline resistor on the `DATA` line and a `470–1000 µF` capacitor across `5V`/`GND` are recommended.
- Do not power long strips (> 20–30 LEDs) from a computer USB port — use a dedicated `5V` (or `12V` for 12V strips) power supply.

**Recommended clean DATA pins:**
- **ESP32-C3 Super Mini / Zero:** `GPIO 10` (default in `esp32c3_tree3d`), plus `GPIO 4, 3, 5, 6, 7`. Avoid `GPIO 8` (onboard LED), `GPIO 9` (BOOT button), and `GPIO 18/19` (USB). `GPIO 20` works with Serial/Adalight disabled, though a brief boot pulse may occur.
- **ESP32 (WROOM / DevKit):** `GPIO 16, 4, 2, 13, 14`.
- **ESP8266 (NodeMCU / Wemos D1 Mini):** `GPIO 2` (`D4`), `GPIO 1` (`TX`), or `GPIO 3` (`RX`).

### Connecting Multiple Strips on Different Pins
WLED-Tree3D supports multiple addressable strips wired to separate GPIOs on one controller — all strips are combined into a single contiguous index (`0 … total LEDs`), so the 3D scanner, map, all 25 3D effects, text, Draw 3D, and GIFs treat them as one unified tree (up to **2048 LEDs** total on ESP32/C3/S2/S3 and **512 LEDs** on ESP8266):

- **ESP32-C3:** up to **2** independent pins (2 hardware RMT channels, e.g. `GPIO 10` + `GPIO 4`).
- **ESP8266:** up to **3** pins (1–2 recommended: `GPIO 2`, `GPIO 1`, `GPIO 3`).
- **ESP32 (WROOM / DevKit):** up to **8** independent RMT pins (connect 3, 4, 5…8 strips directly).
- **ESP32-S2 / ESP32-S3:** up to **4** RMT pins (+ up to 8 parallel I2S/LCD outputs).

**How to connect 3, 4, or more strips:**
- **Easiest option (works on ESP32-C3 too):** daisy-chain strips in series (`DOUT → DIN`) while injecting fresh `5V + GND` power at the start of each strip. On an **ESP32-C3**, you can chain 2–3 strips on `GPIO 10` plus 2–3 strips on `GPIO 4` (= **4–6 strips** on one board, ~600–800 LEDs per pin at smooth FPS, up to **2048 LEDs** total).
- **Need 3–8 separate pins** (e.g. fairy-light "seed" strings without a `DOUT` tail): use an **ESP32 (WROOM / DevKit)** for up to **8 pins**, or an **ESP32-S3** for **4 RMT pins** (up to 8–10 via I2S/LCD).
- **Multiple controllers over Wi-Fi (DDP):** add a virtual **`DDP RGB (network)`** output in `/settings/leds` pointing to a second WLED board's IP so both boards act as a single 3D tree.

**Setup steps:**
1. Open **Config → LED Preferences** (`/settings/leds`), click **`+`**, and add each strip (`GPIO`, length, and color order).
2. Leave **Make a segment for each output** **unchecked** so all strips share one unified 3D segment.
3. Supply `5V` power to each strip with a shared **`GND`** to the ESP, then run 3D scanning — the scanner maps LEDs across all connected strips automatically.
4. **Automatic per-strip color-order calibration:** even if your strips have **different color orders** (on separate GPIO pins **or chained in series `DOUT → DIN`**), after scanning the controller automatically detects the real color order of every physical output and chained segment (`ColorOrderMap`), shows the exact list of changes per GPIO/range, and asks for confirmation before saving.

---

## Installation and Flashing

### Option 1 (Easiest): Browser Web Flasher (USB)

No desktop tools required — plug the board into a data USB cable and open in **Google Chrome**, **Microsoft Edge**, or **Opera**:

1. Open the **[WLED-Tree3D Web Flasher](https://sergey125.github.io/WLED-Tree3D/flash.html)** (`https://sergey125.github.io/WLED-Tree3D/flash.html`).
2. Select your board (e.g. **ESP32-C3 Super Mini — Tree3D** or **ESP8266 4MB — 160 MHz Tree3D**).
3. Click **Install WLED-Tree3D via USB**, choose the COM/USB port, and wait for flashing to complete (bootloader, partition table, and latest firmware are flashed automatically).
   - *ESP32-C3 Super Mini / ESP32-S2 / ESP32-S3 tip:* if the board isn't detected or won't enter download mode, hold **BOOT**, tap **RST** (or plug USB while holding **BOOT**), release **BOOT**, and start the install.
4. Alternatively, flash stock WLED via [install.wled.me](https://install.wled.me/), join Wi-Fi, and upload the matching `.bin` from [Releases](https://github.com/Sergey125/WLED-Tree3D/releases/latest) at `http://<IP>/update`.

### Option 2: Wi-Fi OTA Update
1. If stock WLED or an older WLED-Tree3D is already installed, open `http://<IP>/update`.
2. When migrating from stock WLED, upload the `.bin` for your board from [Releases](https://github.com/Sergey125/WLED-Tree3D/releases/latest) (you may need to check *Ignore firmware validation* on the initial switch).
3. All future `WLED-Tree3D` updates install in **1 click** via **Auto-Update** (with automatic SHA-256 verification).

### Option 3: CLI USB Flashing (`PlatformIO` / `esptool.py`)

**ESP32-C3 / ESP32 / ESP32-S2 / ESP32-S3:**
```bash
pio run -e esp32c3_tree3d -t upload --upload-port /dev/cu.usbmodem14101
```

**ESP8266:**
```bash
esptool.py --port /dev/ttyUSB0 write_flash 0x0 WLED_1.2.15_ESP8266_160_tree3d.bin
```

### Initial Configuration & Home Assistant
1. If Wi-Fi isn't configured yet, connect to the **`WLED-AP`** hotspot (password `wled1234`), open `http://4.3.2.1`, and enter your home Wi-Fi credentials.
2. Open **Config → LED Preferences** (`/settings/leds`):
   - Set **GPIO** (`esp32c3_tree3d` defaults to `GPIO 10`), **Length** (exact LED count, e.g. `100` or `200`), and color order (`RGB` / `GRB`). Use **`+`** if adding multiple strips on separate pins.
   - Optionally enable **Off Refresh** and set a power supply current limit, then click **Save**.
3. **Optional PIN Lock:** set a 4-digit PIN in **Config → Security & Updates** (`/settings/sec`) to protect settings, OTA updates, scanning, and 3D map writes.
4. **Home Assistant:** with built-in mDNS and full WLED JSON/WebSocket API support, Home Assistant discovers **WLED-Tree3D** automatically (or add it manually via *Settings → Devices & Services → Add Integration → WLED*). All 25 3D effects, presets, and playlists appear immediately.

---

## Step-by-Step Guide: 3D Camera Scanning

> All 25 3D effects work **out of the box** using the default spiral cone. Scanning maps every physical LED's real 3D coordinates so effects, drawings, and text align accurately with your tree.

### Step 1. Start the Live Online Scanner (No Video Upload!)
- Click **Tree 3D** (`/tree`) in the WLED top bar → **Scanner** tab.
- Tap the green **Start Online Live Camera Scanner** button:
  1. The controller starts an autonomous **white optical beacon** (works with **any** `RGB` / `GRB` / `BRG` color order).
  2. Your phone opens the live camera in HTTPS Studio ([`sergey125.github.io/WLED-Tree3D/#scan`](https://sergey125.github.io/WLED-Tree3D/#scan)) — **no video files and no browser flags needed**.
  3. Hold the phone upright pointing at the tree (**top of frame = tree tip**; top & base are detected automatically, or tap 2 points manually if desired) and tap **Capture View (~6s)**.
  4. Walk ~90° around the tree and repeat:
     - **360° full wrap:** capture **3–4 views** around the tree;
     - **front-only matrix / zigzag wrap:** **2 views** slightly from the left (~−35°) and right (~+35°) are enough.
- *Fallback:* a recorded video file decoder (using the same white beacon and auto top/base) is also available at the bottom of the Scanner tab.

### Step 2. Build, Save, and Align the Front Side
1. **No need to measure or enter tree height or LED spacing** — both are determined automatically directly from the camera detections (including multi-strip breaks across separate GPIO pins). Keep **Interpolate gaps** enabled.
2. Tap **Build 3D Map & Save to WLED** — your browser reconstructs the 3D coordinates, packs the compact `TR3D` binary, and sends it straight back to the controller (`/tree3d.bin`) without Mixed Content issues.
3. **Per-strip color-order auto-calibration:** during scanning, the beacon probes Red & Green channels at each decoded LED's coordinates. If any strip (on separate GPIOs or chained in series `DOUT → DIN`) has the wrong color order configured, the controller **lists the exact proposed changes per GPIO/segment** and asks for confirmation before saving (no reboot required).
4. **1-Photo Front & Mirror Alignment:** on the **3D Map** tab under **Front Side & Mirror Check**:
   - Tap **📷 Auto from Photo (Front + Mirror)** — the tree lights up as a 3-color RGB compass for 45 seconds; take **1 photo from the front** (works over plain HTTP!), and the app automatically computes the **exact front angle and mirror state**.
   - Live verification lights up on the tree (**GREEN left · WHITE center stripe · RED right**, dim blue in back). Fine-tune with the **Front (°)** slider or **⇄ Mirror Left/Right** if desired, then tap **Save Front**.

> **Dedicated 3D-Tree workflow:**
> - **Custom 3D Scrolling Text:** choose `3D Marquee` (`fx 236`) or `Scrolling Text` (`fx 122`) directly on `/tree` to open the inline editor (text, letter & background colors, quick chips, and **★ Save Preset**). Font scale and resolution adapt automatically to sparse garlands and front-matrix wraps.
> - **Draw on Tree & Custom 3D GIFs:** use **Draw** (`/tree#draw`) for live painting on the tree (20-step Undo, 4 templates, multi-frame GIFs, **★ Save Preset**, and Saved GIF Manager) or **PixelForge** (`/pixelforge.htm`) to upload any `.gif`/`.png`/`.jpg` played via `Image` (`fx 53`).
> - **Map Quality Check, History & 1-Click Rollback:** check the quality badge (`Excellent / Good / Rescan suggested`) & wrap mode on the **3D Map** tab, tap **Highlight Missing LEDs** to inspect coverage live on the tree, and use **⏪ Calibration History & Rollback** to roll back to any of the last 4 backups or the auto-protected **⭐ Best** slot stored on Flash (plus a downgrade warning before overwriting a better map). Tip: calibrate before hanging large ornaments and tap **⭐ Pin current as best**.
> - **3D + WLED Playlist Builder:** expand **🎬 3D Playlist Builder** on the **3D Map** tab to pick any mix of 3D effects and all **164 standard WLED effects** with **72 palettes**, set per-effect durations (`3–600 s`), arrange order (`▲/▼`) or enable **🔀 Shuffle**, preview live (`▶`), and toggle **⚡ Auto-start on boot**.
> - **3D Peek:** the native WLED **Peek** button opens the interactive 3D tree preview.

> For OpenCV Bundle Adjustment refinement on desktop, click **Export Views JSON**, run `companion/reconstruct.py`, and import the resulting `map.json`.

---

## 25 Built-In Standalone 3D Effects

Available both in the standard WLED effects list (`fx 220–244`) and as quick buttons on `/tree`, with full preset/playlist support, **Speed** & **Intensity** controls, and automatic density scaling (`fx 240–244` are additionally tuned with lush volumetric halos for sparse ~100 LED / 10 cm garlands):

| ID | Effect Name | Description |
| ---: | --- | --- |
| 220 | `3D Spiral` | Rotating volumetric spiral wrapping up the tree |
| 221 | `3D Wave` | Horizontal light wave rising along the tree height |
| 222 | `3D Snowfall` | Falling 3D snowflakes with swirling circumference drift |
| 223 | `3D Aurora` | Shimmering volumetric northern lights ribbons |
| 224 | `3D Color Stripes` | Rotating vertical color sectors around the tree |
| 225 | `3D Blue-Green` | Deep sapphire and emerald 3D waves |
| 226 | `3D Candy Stripe` | Classic red-and-white holiday candy cane spiral |
| 227 | `3D Light Scissors` | Counter-rotating intersecting light planes |
| 228 | `3D Floating Eclipse` | Orbiting volumetric sphere with glowing halo |
| 229 | `3D Breathing Crystal` | Pulsing 3D core and faceted reflections |
| 230 | `3D Color Clouds` | Smooth drifting 3D color clouds |
| 231 | `3D Hourglass` | Flowing luminous grains pouring top-to-bottom |
| 232 | `3D Moon & Comet` | Orbiting comet with glowing tail around the canopy |
| 233 | `3D Frost Branches` | Spreading icy frost pulses through the branches |
| 234 | `3D Fireflies` | Wandering 3D fireflies glowing across the tree volume |
| 235 | `3D Year 2027` | Rotating 3D "2027" display |
| 236 | `3D Marquee` | Adaptive 3D scrolling banner / custom text |
| 237 | `3D Fireworks` | Launching 3D rockets bursting into spherical shells |
| 238 | `3D Resonance` | Multi-layered volumetric harmonic pulse |
| 239 | `3D Map Test` | Calibration verifier: X (red), Y (green), and Z (blue) planes |
| 240 | `3D Baubles` | Pine-green tree with 8 glowing 3D ornaments and a golden tree-topper star |
| 241 | `3D Snow Drift` | Large 3D snowflakes building up a snowdrift from the base with a golden shake-off |
| 242 | `3D Frost & Thaw` | Rising icy frost wave followed by a warm golden thaw from the top |
| 243 | `3D Cozy Fireplace` | Volumetric 3D flames with hot core and rising ember sparks |
| 244 | `3D Winter Storm` | Stormy night sky with volumetric double-flash 3D lightning bolts |

---

## Live 3D Music Mode

The **Music** tab (`/tree#music`) provides 8 real-time 3D audio-reactive effects driven by bass, mids, highs, and beat detection:
`Rings`, `Spectrum`, `Sparks`, `Wave EQ`, `Beat Stripes`, `Blue Flares`, `Red Rain`, `Music Fire`.

- **Local Audio File (MP3/WAV/OGG):** works **even over plain `http://<IP>/tree` without HTTPS**.
- **Microphone:** works on HTTPS Studio or when the controller origin is allowed in Chrome.
- Frames stream at ~28 FPS over binary WebSocket (`0x54`); clicking **Stop** seamlessly returns the controller to its built-in effect.

---

## OTA Auto-Updates

1. Open **Config → Security & Updates → Manual OTA Update** (`/update`) or tap **Auto-Update OTA** on the **Info** tab in `/tree`.
2. The updater fetches the latest stable `vX.Y.Z` release from `Sergey125/WLED-Tree3D`, selects the exact binary matching your board and variant (`release + release_suffix`), and verifies **SHA-256** and file size before flashing.
3. Your Wi-Fi settings, LED pins, presets, and `/tree3d.bin` 3D map are preserved across updates.
4. The `ota-firmware` mirror branch stays compact automatically — Release CI prunes older binary versions on each release.

---

## HTTP / WebSocket API and TR3D Map Format

- `GET /tree` — built-in WLED-Tree3D web UI.
- `GET /api/tree3d/info` — 3D map status, LED count, wrap mode (`flatMode`), `densityScale`, configured buses (`GPIO`, start, length, color order), board limit, and first 3D effect ID.
- `GET /api/tree3d/map` — streams the active 3D map as JSON (`map.json`, O(1) RAM).
- `POST /api/tree3d/map` — uploads compact `TR3D` binary map (atomic save to `/tree3d.bin`).
- `DELETE /api/tree3d/map` — archives the current map to rollback history, removes `/tree3d.bin`, and restores the default cone.
- `GET /api/tree3d/history` & `POST /api/tree3d/history?op=restore|pin|delete&slot=best|b1..b4` — lists Flash calibration backups (`⭐ best` + 4 recent slots), restores any snapshot in 1 click, pins the active map as best, or deletes backup slots.
- `POST /api/tree3d/scan?op=all|single|mask|seq|compass|off|release&...` — controls LEDs, white optical beacon, and 3-color RGB compass during scanning & front alignment.
- `GET /api/tree3d/colororder?ranges=start-len:RG,...` & `POST /api/tree3d/colororder?buses=idx:ord,...&com=start-len:ord,...&setCom=1` — per-bus (GPIO) and series-chain (`ColorOrderMap`) color-order detection and confirmed save.
- `WS /ws` (binary frame, byte `0` = `0x54` `'T'`) — `[0x54, startHi | (flush ? 0x80 : 0), startLo, R0, G0, B0, ...]` for real-time 3D frame streaming.

---

## Building and Testing from Source

```bash
npm ci
npm run build
npm test -- --test-concurrency=1
c++ -std=c++17 -O2 -Wall -Wextra -fsanitize=undefined,float-divide-by-zero -fno-sanitize-recover=all tools/test-tree3d.cpp -o /tmp/test-tree3d -lm && /tmp/test-tree3d
pio run -e esp32c3_tree3d -e nodemcuv2_160_tree3d -e esp32dev
```

Original companion tools (`scan.py`, `reconstruct.py`, `effects.py`, Android app) are kept in [`companion/`](companion/).

---

## License

**WLED-Tree3D** is a fork of [WLED](https://github.com/wled/WLED) and is licensed under the **European Union Public Licence v. 1.2 (EUPL-1.2)** — see [`LICENSE`](LICENSE) for the full license text.

- You are free to use, modify, and redistribute the firmware and source code, provided that copyright notices are preserved and derivative works are shared under EUPL-1.2 (or a compatible license listed in the EUPL-1.2 appendix).
- This software is provided **"AS IS"**, without warranty of any kind; the authors are not liable for any damage to hardware or property arising from its use.
