"""Readable Colab cells; embedded source is isolated in a collapsed setup cell."""


def cells(bundle, fingerprint):
    result = []
    def markdown(text):
        result.append({"cell_type": "markdown", "metadata": {}, "source": text.splitlines(keepends=True)})
    def code(text, hidden=False):
        result.append({"cell_type": "code", "execution_count": None, "metadata": {"jupyter": {"source_hidden": True}} if hidden else {}, "outputs": [], "source": text.strip().splitlines(keepends=True)})

    markdown("""# AI Process Architect · Qwen на T4

Выполните основные шаги **1–6 сверху вниз** или выберите «Выполнить все».
Дополнительные действия ниже выполняются только по кнопкам: повторное подключение,
повторное скачивание и остановка. Они не запускаются автоматически.

**Если Cloudflare отказывает, модель не нужно скачивать заново.** Повторите шаг 4,
затем 5, когда ограничение закончится. Точное время снятия ограничения неизвестно.
Не публикуйте файл сессии: внутри находится токен. Не перезапускайте сеанс без
необходимости — модель останется в памяти до его завершения.

## 1. Проверка ресурсов
Нужны GPU T4 и не менее 12 GiB свободного диска. Google не гарантирует выдачу GPU.
""")
    code('''import os, sys, shutil
from pathlib import Path
import torch

MODEL_ID = "Qwen/Qwen3-4B-Instruct-2507"
if not torch.cuda.is_available():
    raise RuntimeError("GPU не выделен. Выберите T4 в настройках Colab.")
free_gib = shutil.disk_usage("/content").free / 1024**3
print("GPU:", torch.cuda.get_device_name(0))
print(f"Свободный диск: {free_gib:.1f} GiB")
if free_gib < 12:
    raise RuntimeError("Недостаточно места. Удалите старую среду с весами Llama и начните заново.")
print("Ресурсы проверены. Перейдите к шагу 2.")''')
    markdown("""## 2. Установка и подготовка
Исходники встроены в этот notebook из локального проекта. GitHub не используется.
Длинный служебный код свёрнут; установка выполняется один раз на версию сборки.
При загрузке новой версии notebook в уже работающий сеанс потребуется его перезапуск.
""")
    code(f'''import base64, subprocess
VERSION = {fingerprint!r}
if globals().get("_PA_VERSION") not in (None, VERSION):
    raise RuntimeError("Загружена другая версия кода. Перезапустите сеанс Colab один раз.")
root = Path("/content/process-architect")
if globals().get("_PA_VERSION") != VERSION:
    bundle = {bundle!r}
    for name, encoded in bundle.items():
        target = root / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(base64.b64decode(encoded))
    os.environ["MODEL_ID"] = MODEL_ID
    os.environ["TOKENIZERS_PARALLELISM"] = "false"
    os.environ["HF_HOME"] = "/content/huggingface"
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "-r", str(root / "inference/requirements.txt")], check=True)
    sys.path.insert(0, str(root / "inference"))
    import inference_server as server
    if not hasattr(server, "connect_tunnel"):
        raise RuntimeError("В памяти старый сервер. Перезапустите сеанс Colab.")
    _PA_VERSION = VERSION
print("Готово. Версия сборки:", VERSION[:12])''', hidden=True)
    markdown("""## 3. Загрузка модели и запуск API
Первый запуск скачивает около 8 GB. Повторный запуск использует ту же модель и API.
Не меняйте MODEL_ID после загрузки без перезапуска сеанса.
""")
    code('''if server.MODEL_ID != MODEL_ID:
    raise RuntimeError("Модель уже настроена иначе. Перезапустите сеанс для смены модели.")
server.get_model()
server.start_api()
print("Модель готова:", server.MODEL_ID)
print("API готов. Перейдите к шагу 4.")''')
    markdown("""## 4. Подключение Cloudflare
Подключение работает в фоне. При отказе — максимум три попытки с паузами.
Повторное выполнение этой ячейки не создаёт второй туннель, пока первый работает.
После исчерпания попыток можно выполнить этот шаг позже — модель не перезагрузится.
""")
    code('''print(server.connect_tunnel())''')
    markdown("""## 5. Получение файла сессии
Ждём подключения до пяти минут. Файл создаётся только после регистрации соединения.
Разрешите скачивание в «Загрузки»: работающий START.cmd подхватит URL/токен.
Если браузер отклонил скачивание, повторите только эту ячейку.
""")
    code('''from google.colab import files
session_path = server.export_session(timeout=300)
if session_path:
    try:
        files.download(str(session_path))
        print("Файл передан браузеру. Проверьте Загрузки и окно START.cmd.")
    except Exception:
        print("Браузер не принял скачивание. Разрешите его и повторите шаг 5.")
else:
    print("Файл пока не готов. Посмотрите статус на шаге 6; повторите шаги 4 и 5 позже.")''')
    markdown("""## 6. Диагностика и управление
Статус модели отдельно от статуса туннеля. Токен не выводится.
После переподключения повторите скачивание: старый URL может перестать работать.
Кнопки ниже не выполняют действий при обычном «Выполнить все».
""")
    code('''print("Модель:", server.MODEL_ID, "—", server.model_state)
print("Подключение:", server.connection_status())
print("Если ready: вернитесь на сайт, загрузите P001 и подтвердите анализ.")

import ipywidgets as widgets
from IPython.display import display
output = widgets.Output()
def reconnect(_):
    with output:
        print(server.connect_tunnel())
def download(_):
    with output:
        path = server.export_session(timeout=0)
        if path:
            try: files.download(str(path))
            except Exception: print("Разрешите скачивание и попробуйте ещё раз.")
def stop(_):
    with output: server.stop_connection()
buttons = [widgets.Button(description=text) for text in ("Подключить снова", "Скачать сессию", "Остановить туннель")]
for button, callback in zip(buttons, (reconnect, download, stop)):
    button.on_click(callback)
display(widgets.HBox(buttons), output)''')
    markdown("""### Что означает статус
| Статус | Действие |
|---|---|
| connecting | Подождать создания соединения |
| waiting | Автоматическая пауза перед следующей попыткой |
| ready | Скачать сессию и запустить анализ на сайте |
| failed | Внешний сервис не подключился; повторить шаг 4 позже |
| stopped | Туннель остановлен вручную; модель сохранена |

HTTP 429 означает ограничение Cloudflare. Автоповторы не отменяют его и не гарантируют успех.
После разрыва туннеля скачайте новый файл сессии. Закрытие/удаление среды Colab выгружает модель.
""")
    return result
