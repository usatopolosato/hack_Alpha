"""Bounded Quick Tunnel recovery, independent of model and HTTP server lifetime."""
import json
from pathlib import Path
import queue
import re
import subprocess
import threading
import time

URL_PATTERN = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com\b", re.I)


def retry_delay(attempt, output, delays=(30, 60)):
    match = re.search(r"retry[- ]after\s*[:=]\s*(\d+)", output, re.I)
    base = delays[min(attempt, len(delays) - 1)] if delays else 0
    return max(base, int(match[1]) if match else 0)


class TunnelManager:
    def __init__(self, binary, origin, session_file, token, model_id, *, delays=(30, 60), startup_timeout=60, popen=subprocess.Popen, log=print, waiter=None):
        self.binary, self.origin = str(binary), origin
        self.session_file = Path(session_file)
        self.token, self.model_id = token, model_id
        self.delays, self.startup_timeout = delays, startup_timeout
        self.popen, self.log = popen, log
        self.stop_event, self.ready_event = threading.Event(), threading.Event()
        self.waiter = waiter or self.stop_event.wait
        self.lock = threading.Lock()
        self.thread = None
        self.process = None
        self.state, self.error, self.url = "stopped", None, None
        self.retry_after = 0

    def status(self):
        return {"status": self.state, "url": self.url, "error": self.error}

    def start(self):
        with self.lock:
            if self.thread and self.thread.is_alive():
                return self.status()
            self.stop_event.clear()
            self.ready_event.clear()
            self.state, self.error = "connecting", None
            self.thread = threading.Thread(target=self._run, name="quick-tunnel", daemon=True)
            self.thread.start()
        return self.status()

    def wait_ready(self, timeout=300):
        if self.ready_event.is_set():
            return True
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            if self.ready_event.wait(min(.2, max(0, deadline - time.monotonic()))):
                return True
            if self.state in {"failed", "stopped"}:
                return False
        return False

    def stop(self):
        self.stop_event.set()
        self._terminate()
        if self.thread and self.thread is not threading.current_thread():
            self.thread.join(timeout=6)
        self._invalidate()
        self.state = "stopped"

    def _terminate(self):
        process = self.process
        if process and process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=3)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=3)
        if process and process.stdout:
            process.stdout.close()

    def _invalidate(self):
        self.ready_event.clear()
        self.url = None
        self.session_file.unlink(missing_ok=True)

    def _export(self, url):
        self.session_file.parent.mkdir(parents=True, exist_ok=True)
        temp = self.session_file.with_suffix(".tmp")
        # Restrict permissions before writing credentials, then atomically replace.
        import os
        fd = os.open(temp, os.O_CREAT | os.O_WRONLY | os.O_TRUNC, 0o600)
        try:
            os.fchmod(fd, 0o600) if hasattr(os, "fchmod") else None
            with os.fdopen(fd, "w", encoding="utf-8") as stream:
                fd = None
                json.dump({"tunnelUrl": url, "sessionToken": self.token, "modelId": self.model_id, "createdAt": time.time()}, stream)
            temp.replace(self.session_file)
        finally:
            if fd is not None:
                os.close(fd)

    def _attempt(self):
        messages = queue.Queue()
        process = self.popen([self.binary, "tunnel", "--url", self.origin], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1)
        self.process = process
        def read_output():
            try:
                for line in process.stdout:
                    messages.put(line)
            except (OSError, ValueError):
                pass
            finally:
                messages.put(None)
        threading.Thread(target=read_output, daemon=True).start()
        deadline = time.monotonic() + self.startup_timeout
        url, registered, output = None, False, ""
        while not self.stop_event.is_set():
            if time.monotonic() >= deadline:
                raise RuntimeError("Туннель не подключился за отведённое время.")
            try:
                line = messages.get(timeout=.1)
            except queue.Empty:
                continue
            if line is None:
                raise RuntimeError("Cloudflare завершил процесс до подключения.")
            # Keep only a bounded diagnostic buffer. Never print tokens or raw output.
            output = (output + line)[-8000:]
            match = URL_PATTERN.search(line)
            if match:
                url = match[0]
            if re.search(r"(?:status\s*[:=]?\s*429|Too Many Requests)", line, re.I):
                self.retry_after = retry_delay(0, output, self.delays)
                raise RuntimeError("Cloudflare ограничил создание туннелей (HTTP 429).")
            if "Registered tunnel connection" in line:
                registered = True
            if url and registered:
                self._export(url)
                self.url, self.state, self.error = url, "ready", None
                self.ready_event.set()
                self.log("Туннель подключён. Файл сессии готов; выполните шаг скачивания.")
                while not self.stop_event.wait(.2):
                    # Drain cloudflared output while monitoring, so logs cannot
                    # accumulate for the entire notebook session.
                    while True:
                        try:
                            message = messages.get_nowait()
                            if message is None:
                                raise RuntimeError("Соединение Cloudflare завершилось.")
                        except queue.Empty:
                            break
                    if process.poll() is not None:
                        raise RuntimeError("Соединение Cloudflare завершилось.")
                return

    def _run(self):
        self._invalidate()
        try:
            for attempt in range(len(self.delays) + 1):
                if self.stop_event.is_set():
                    return
                self.state = "connecting"
                self.retry_after = 0
                self.log(f"Подключение туннеля: попытка {attempt + 1}/{len(self.delays) + 1}.")
                try:
                    self._attempt()
                    return
                except Exception as error:
                    self.error = str(error)
                finally:
                    self._terminate()
                    self._invalidate()
                if self.stop_event.is_set():
                    return
                if attempt < len(self.delays):
                    delay = max(self.delays[attempt], self.retry_after)
                    self.state = "waiting"
                    self.log(f"{self.error} Следующая попытка через {delay} сек. Модель остаётся в памяти.")
                    if self.waiter(delay):
                        return
            self.state = "failed"
            self.log("Попытки закончились. Модель и API сохранены. Повторите только шаг подключения позже.")
        finally:
            if self.stop_event.is_set():
                self.state = "stopped"
