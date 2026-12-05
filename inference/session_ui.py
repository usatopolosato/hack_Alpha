"""Render a local connection link and selectable fallback, without JavaScript."""
import base64
import html
from pathlib import Path
import json


def connection_html(path):
    session = json.loads(Path(path).read_text(encoding="utf-8-sig"))
    encoded = base64.urlsafe_b64encode(json.dumps(session, ensure_ascii=False).encode()).decode().rstrip("=")
    link = "http://127.0.0.1:5173/#connect=" + encoded
    fallback = html.escape(json.dumps(session, ensure_ascii=False), quote=True)
    return f'''<div style="border:1px solid #cce5dd;border-radius:12px;padding:18px">
<h3>Подключение готово</h3>
<p>START.cmd должен работать на вашем компьютере.</p>
<a href="{html.escape(link, quote=True)}" target="_blank" rel="noreferrer noopener"
style="display:inline-block;background:#137b71;color:white;padding:12px 18px;border-radius:8px;text-decoration:none">Подключить сайт</a>
<p>Сайт сам заполнит и сохранит URL и токен. Скачивать JSON не нужно.</p>
<details><summary>Если ссылка не открылась: скопировать JSON</summary>
<p>Нажмите в поле, Ctrl+A, Ctrl+C. Вставьте в поле «JSON сессии» на сайте.</p>
<textarea rows="5" readonly style="width:100%;box-sizing:border-box">{fallback}</textarea></details>
<small>Ссылка и JSON содержат ключ доступа. Не публикуйте этот вывод notebook.</small></div>'''
