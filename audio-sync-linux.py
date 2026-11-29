#!/usr/bin/env python3
"""
Sago UI - Live Isolated Audio Sync Bridge for Linux (PipeWire / PulseAudio)
Protocol-compatible with Windows audio-sync.ps1 (v3) on 127.0.0.1:29771.
Zero mandatory pip dependencies (pure Python 3 stdlib + optional numpy fast-path + pactl / parec).
"""

import argparse
import base64
import hashlib
import math
import os
import re
import select
import shutil
import signal
import socket
import struct
import subprocess
import sys
import threading
import time

try:
    import fcntl
except ImportError:
    fcntl = None

try:
    import numpy as np
except ImportError:
    np = None

FFT_SIZE = 1024
HALF_FFT = FFT_SIZE // 2
BAND_COUNT = 16
SAMPLE_RATE = 48000
CHANNELS = 2
WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"


def clamp(v: float, lo: float, hi: float) -> float:
    return lo if v < lo else (hi if v > hi else v)


def clamp_int(v: int, lo: int, hi: int) -> int:
    return lo if v < lo else (hi if v > hi else v)


def is_allowed_origin(origin: str) -> bool:
    if not origin:
        return True
    o = origin.strip().lower()
    if o == "null":
        return True
    allowed_prefixes = (
        "https://xpui.app.spotify.com",
        "https://open.spotify.com",
        "sp://",
        "app://",
        "file://",
        "http://127.0.0.1",
        "http://localhost",
        "https://127.0.0.1",
        "https://localhost",
    )
    return any(o.startswith(prefix) for prefix in allowed_prefixes)


def build_fft_tables(n: int):
    bits = int(math.log2(n))
    bit_rev = [0] * n
    for i in range(n):
        rev = 0
        x = i
        for _ in range(bits):
            rev = (rev << 1) | (x & 1)
            x >>= 1
        bit_rev[i] = rev

    stages = []
    length = 2
    while length <= n:
        half = length >> 1
        ang = -2.0 * math.pi / length
        tw_re = [math.cos(ang * k) for k in range(half)]
        tw_im = [math.sin(ang * k) for k in range(half)]
        stages.append((length, half, tw_re, tw_im))
        length <<= 1

    win = []
    for i in range(n):
        x = i / (n - 1)
        hann = 0.5 * (1.0 - math.cos(2.0 * math.pi * x))
        win.append(hann * (0.65 + 0.70 * x))

    return bit_rev, stages, win


BIT_REV, FFT_STAGES, WINDOW = build_fft_tables(FFT_SIZE)
NP_WINDOW = np.array(WINDOW, dtype=np.float64) if np is not None else None


def fft_inplace(re_buf: list, im_buf: list) -> None:
    n = FFT_SIZE
    for i in range(n):
        j = BIT_REV[i]
        if i < j:
            re_buf[i], re_buf[j] = re_buf[j], re_buf[i]
            im_buf[i], im_buf[j] = im_buf[j], im_buf[i]

    for length, half, tw_re, tw_im in FFT_STAGES:
        for i in range(0, n, length):
            for k in range(half):
                u = i + k
                v = u + half
                wr = tw_re[k]
                wi = tw_im[k]
                rv = re_buf[v]
                iv = im_buf[v]
                vr = rv * wr - iv * wi
                vi = rv * wi + iv * wr
                ru = re_buf[u]
                iu = im_buf[u]
                re_buf[v] = ru - vr
                im_buf[v] = iu - vi
                re_buf[u] = ru + vr
                im_buf[u] = iu + vi


def _block_is_spotify_app(block_lines: list) -> bool:
    """Match strictly Spotify app identity (never browser tab media.name)."""
    for line in block_lines:
        stripped = line.strip().lower()
        if stripped.startswith(("application.process.binary", "application.name", "node.name")):
            if "spotify" in stripped:
                return True
    return False


def find_spotify_sink_input() -> str:
    """Return PulseAudio / PipeWire sink-input ID for Spotify, or empty string if not playing."""
    if not shutil.which("pactl"):
        return ""
    try:
        proc = subprocess.run(
            ["pactl", "list", "sink-inputs"],
            capture_output=True,
            text=True,
            timeout=1.8,
            env={**os.environ, "LC_ALL": "C"},
        )
        if proc.returncode != 0:
            return ""
        current_id = ""
        block_lines = []
        for line in proc.stdout.splitlines():
            m = re.match(r"^Sink Input #(\d+)", line.strip())
            if m:
                if current_id and _block_is_spotify_app(block_lines):
                    return current_id
                current_id = m.group(1)
                block_lines = []
            elif current_id:
                block_lines.append(line)
        if current_id and _block_is_spotify_app(block_lines):
            return current_id
    except Exception:
        pass
    return ""


def get_default_monitor_source() -> str:
    if not shutil.which("pactl"):
        return ""
    try:
        proc = subprocess.run(
            ["pactl", "get-default-sink"],
            capture_output=True,
            text=True,
            timeout=1.5,
            env={**os.environ, "LC_ALL": "C"},
        )
        sink = proc.stdout.strip()
        if proc.returncode == 0 and sink:
            return f"{sink}.monitor"
    except Exception:
        pass
    return "@DEFAULT_MONITOR@"


def is_spotify_process_running() -> bool:
    """Exact Spotify executable detection without self-matching or browser tab false positives."""
    if os.path.isdir("/proc"):
        try:
            for entry in os.listdir("/proc"):
                if not entry.isdigit():
                    continue
                try:
                    with open(f"/proc/{entry}/comm", "r", encoding="utf-8", errors="ignore") as fh:
                        comm = fh.read().strip().lower()
                    if comm in ("spotify", "spotify-launche"):
                        return True
                except OSError:
                    continue
            return False
        except OSError:
            pass
    try:
        proc = subprocess.run(["pgrep", "-x", "spotify"], capture_output=True, timeout=1.2)
        return proc.returncode == 0
    except Exception:
        return False


def self_check() -> int:
    parec_path = shutil.which("parec")
    pactl_path = shutil.which("pactl")
    if not parec_path or not pactl_path:
        print("[Sago Audio Sync] ERR: 'parec' or 'pactl' not found (install pulseaudio-utils / pipewire-pulse).")
        return 1
    fft_mode = "numpy-rfft" if np is not None else "pure-python"
    sink_input = find_spotify_sink_input()
    if sink_input:
        print(f"[Sago Audio Sync] Self-check: OK [SPOTIFY-ONLY SINK-INPUT #{sink_input}] | 48000Hz, 2ch, float32le ({fft_mode})")
    else:
        mon = get_default_monitor_source()
        print(f"[Sago Audio Sync] Self-check: INFO Spotify stream idle -> fallback monitor '{mon}' ready ({fft_mode}).")
    return 0


class BridgeServer:
    def __init__(self, port: int, log_path: str = ""):
        self.port = port
        self.log_path = log_path
        self.running = True
        self.start_monotonic = time.monotonic()
        self.wake_event = threading.Event()

        self.client_lock = threading.Lock()
        self.ws_clients = []
        self.sse_clients = []

        self.state_lock = threading.Lock()
        self.st = {
            "sub": 0.0, "bass": 0.0, "mid": 0.0, "high": 0.0,
            "energy": 0.0, "db": -120.0,
            "kick": 0.0, "snare": 0.0, "piano": 0.0, "drop": 0.0,
            "bands": [0.0] * BAND_COUNT,
        }
        self.last_http_poll_ms = -10000

    def elapsed_ms(self) -> int:
        return int((time.monotonic() - self.start_monotonic) * 1000)

    def format_json(self, sub, bass, mid, high, energy, kick, snare, piano, drop, db, bands, ts_ms) -> str:
        b_str = ",".join(f"{(bands[i] if bands else 0.0):.2f}" for i in range(BAND_COUNT))
        return (
            f'{{"t":{ts_ms},"db":{db:.1f},'
            f'"s":{sub:.3f},"b":{bass:.3f},"m":{mid:.3f},"h":{high:.3f},"e":{energy:.3f},'
            f'"k":{kick:.3f},"n":{snare:.3f},"p":{piano:.3f},"d":{drop:.3f},'
            f'"v":[{b_str}]}}'
        )

    @staticmethod
    def build_ws_text_frame(payload: str) -> bytes:
        data = payload.encode("utf-8")
        n = len(data)
        if n < 126:
            return bytes([0x81, n]) + data
        return struct.pack("!BBH", 0x81, 126, n) + data

    def snapshot_json(self) -> str:
        now_ms = self.elapsed_ms()
        with self.state_lock:
            s = self.st
            return self.format_json(
                s["sub"], s["bass"], s["mid"], s["high"], s["energy"],
                0.0, 0.0, 0.0, 0.0, s["db"], s["bands"], now_ms,
            )

    def update_state(self, sub, bass, mid, high, energy, kick, snare, piano, drop, db, bands):
        with self.state_lock:
            self.st["sub"] = sub
            self.st["bass"] = bass
            self.st["mid"] = mid
            self.st["high"] = high
            self.st["energy"] = energy
            self.st["db"] = db
            if kick > self.st["kick"]:
                self.st["kick"] = kick
            if snare > self.st["snare"]:
                self.st["snare"] = snare
            if piano > self.st["piano"]:
                self.st["piano"] = piano
            if drop > self.st["drop"]:
                self.st["drop"] = drop
            if bands is not None:
                self.st["bands"] = list(bands)
            else:
                self.st["bands"] = [0.0] * BAND_COUNT

    def consume_latched_json(self) -> str:
        now_ms = self.elapsed_ms()
        with self.state_lock:
            self.last_http_poll_ms = now_ms
            s = self.st
            payload = self.format_json(
                s["sub"], s["bass"], s["mid"], s["high"], s["energy"],
                s["kick"], s["snare"], s["piano"], s["drop"],
                s["db"], s["bands"], now_ms,
            )
            s["kick"] = 0.0
            s["snare"] = 0.0
            s["piano"] = 0.0
            s["drop"] = 0.0
            return payload

    def has_active_consumers(self, now_ms: int):
        with self.client_lock:
            has_stream = bool(self.ws_clients or self.sse_clients)
        with self.state_lock:
            has_http = (now_ms - self.last_http_poll_ms) < 3000
        return has_stream, has_http

    def broadcast(self, payload: str):
        ws_frame = self.build_ws_text_frame(payload)
        sse_frame = f"data: {payload}\n\n".encode("utf-8")

        with self.client_lock:
            self._send_list(self.ws_clients, ws_frame, is_ws=True)
            if self.sse_clients:
                self._send_list(self.sse_clients, sse_frame, is_ws=False)

    @staticmethod
    def _send_list(clients: list, frame: bytes, is_ws: bool):
        if not clients:
            return
        dead = []
        for sock in clients:
            try:
                r, w, _ = select.select([sock], [sock], [], 0)
                if r:
                    peek = sock.recv(256)
                    if not peek:
                        dead.append(sock)
                        continue
                    if is_ws:
                        opcode = peek[0] & 0x0F
                        if opcode == 0x08:
                            dead.append(sock)
                            continue
                        if opcode == 0x09 and w:
                            sock.sendall(bytes([0x8A, 0x00]))
                if w:
                    sock.sendall(frame)
            except Exception:
                dead.append(sock)
        for d in dead:
            try:
                clients.remove(d)
            except ValueError:
                pass
            try:
                d.close()
            except Exception:
                pass

    def handle_client(self, conn: socket.socket):
        try:
            conn.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            conn.settimeout(3.0)
            raw = conn.recv(4096)
            if not raw:
                conn.close()
                return
            req = raw.decode("utf-8", errors="ignore")
            lines = [ln for ln in req.split("\r\n") if ln]
            if not lines:
                conn.close()
                return

            first = lines[0]
            ws_key = ""
            origin = ""
            for ln in lines[1:]:
                low = ln.lower()
                if low.startswith("sec-websocket-key:"):
                    ws_key = ln.split(":", 1)[1].strip()
                elif low.startswith("origin:"):
                    origin = ln.split(":", 1)[1].strip()

            if not is_allowed_origin(origin):
                conn.sendall(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
                conn.close()
                return

            cors_origin = origin if origin else "https://xpui.app.spotify.com"

            if ws_key:
                accept = base64.b64encode(
                    hashlib.sha1((ws_key + WS_GUID).encode("ascii")).digest()
                ).decode("ascii")
                resp = (
                    "HTTP/1.1 101 Switching Protocols\r\n"
                    "Upgrade: websocket\r\n"
                    "Connection: Upgrade\r\n"
                    f"Sec-WebSocket-Accept: {accept}\r\n\r\n"
                ).encode("ascii")
                hello = self.build_ws_text_frame(self.snapshot_json())
                conn.sendall(resp + hello)
                conn.settimeout(0.05)
                with self.client_lock:
                    self.ws_clients.append(conn)
                    cnt = len(self.ws_clients)
                self.wake_event.set()
                print(f"[Sago Audio Sync] Spotify connected [WS] (clients: {cnt})", flush=True)
                return

            if first.upper().startswith("OPTIONS "):
                resp = (
                    "HTTP/1.1 204 No Content\r\n"
                    f"Access-Control-Allow-Origin: {cors_origin}\r\n"
                    "Vary: Origin\r\n"
                    "Access-Control-Allow-Methods: GET, OPTIONS\r\n"
                    "Access-Control-Allow-Headers: *\r\n"
                    "Access-Control-Allow-Private-Network: true\r\n"
                    "Connection: close\r\n\r\n"
                )
                conn.sendall(resp.encode("ascii"))
                conn.close()
                return

            if " /events" in first.lower():
                init_json = self.snapshot_json()
                resp = (
                    "HTTP/1.1 200 OK\r\n"
                    "Content-Type: text/event-stream\r\n"
                    "Cache-Control: no-cache\r\n"
                    "Connection: keep-alive\r\n"
                    f"Access-Control-Allow-Origin: {cors_origin}\r\n"
                    "Vary: Origin\r\n"
                    "Access-Control-Allow-Private-Network: true\r\n\r\n"
                    f"data: {init_json}\n\n"
                )
                conn.sendall(resp.encode("utf-8"))
                conn.settimeout(0.05)
                with self.client_lock:
                    self.sse_clients.append(conn)
                    cnt = len(self.sse_clients)
                self.wake_event.set()
                print(f"[Sago Audio Sync] Spotify connected [SSE] (clients: {cnt})", flush=True)
                return

            self.wake_event.set()
            body = self.consume_latched_json().encode("utf-8")
            header = (
                "HTTP/1.1 200 OK\r\n"
                "Content-Type: application/json\r\n"
                f"Content-Length: {len(body)}\r\n"
                "Cache-Control: no-store\r\n"
                f"Access-Control-Allow-Origin: {cors_origin}\r\n"
                "Vary: Origin\r\n"
                "Access-Control-Allow-Private-Network: true\r\n"
                "Connection: close\r\n\r\n"
            ).encode("ascii")
            conn.sendall(header + body)
            conn.close()
        except Exception:
            try:
                conn.close()
            except Exception:
                pass

    def start_listener(self, host: str, family: int):
        srv = socket.socket(family, socket.SOCK_STREAM)
        srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        if family == socket.AF_INET6 and hasattr(socket, "IPV6_V6ONLY"):
            try:
                srv.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
            except Exception:
                pass
        srv.bind((host, self.port))
        srv.listen(16)

        def accept_loop():
            while self.running:
                try:
                    conn, _ = srv.accept()
                    threading.Thread(target=self.handle_client, args=(conn,), daemon=True).start()
                except Exception:
                    if not self.running:
                        break
                    time.sleep(0.1)

        threading.Thread(target=accept_loop, daemon=True).start()
        return srv

    def _idle_wait(self, duration_sec: float):
        now_ms = self.elapsed_ms()
        has_stream, _ = self.has_active_consumers(now_ms)
        self.update_state(0, 0, 0, 0, 0, 0, 0, 0, 0, -120.0, None)
        if has_stream:
            self.broadcast(self.format_json(0, 0, 0, 0, 0, 0, 0, 0, 0, -120.0, None, now_ms))
        self.wake_event.clear()
        self.wake_event.wait(0.45 if has_stream else duration_sec)

    def audio_loop(self):
        ring = [0.0] * FFT_SIZE
        ring_pos = 0
        fft_re = [0.0] * FFT_SIZE
        fft_im = [0.0] * FFT_SIZE
        cur_mag = [0.0] * HALF_FFT
        prev_mag = [0.0] * HALF_FFT
        bands = [0.0] * BAND_COUNT

        agc_peak = 0.14
        ref_rms = 0.06
        bass_flux_mean = 0.035
        mid_flux_mean = 0.030
        high_mid_flux_mean = 0.025

        lp1 = 0.0
        lp2 = 0.0
        lp_alpha = 1.0 - math.exp(-2.0 * math.pi * 125.0 / SAMPLE_RATE)
        td_bass_env = 0.0
        td_bass_fast_mean = 0.02

        slow_rms_3s = 0.06
        slow_sub_3s = 0.05
        fast_rms = 0.04

        last_kick_ms = -1000
        last_snare_ms = -1000
        last_piano_ms = -1000
        last_drop_ms = -5000
        last_log_ms = 0
        last_silent_broadcast_ms = 0
        no_sink_streak = 0

        hz_per_bin = SAMPLE_RATE / FFT_SIZE
        b_sub_end = clamp_int(round(95.0 / hz_per_bin), 1, HALF_FFT - 1)
        b_bass_end = clamp_int(round(210.0 / hz_per_bin), b_sub_end + 1, HALF_FFT - 1)
        b_piano_start = clamp_int(round(220.0 / hz_per_bin), 1, HALF_FFT - 1)
        b_piano_end = clamp_int(round(1800.0 / hz_per_bin), b_piano_start + 1, HALF_FFT - 1)
        b_snare_start = clamp_int(round(900.0 / hz_per_bin), 1, HALF_FFT - 1)
        b_snare_end = clamp_int(round(4200.0 / hz_per_bin), b_snare_start + 1, HALF_FFT - 1)
        b_high_start = clamp_int(round(3600.0 / hz_per_bin), 1, HALF_FFT - 1)
        b_high_end = clamp_int(round(14000.0 / hz_per_bin), b_high_start + 1, HALF_FFT - 1)

        min_log = math.log(38.0)
        max_log = math.log(13500.0)
        band_ranges = []
        for b in range(BAND_COUNT):
            f0 = math.exp(min_log + (max_log - min_log) * b / BAND_COUNT)
            f1 = math.exp(min_log + (max_log - min_log) * (b + 1) / BAND_COUNT)
            i0 = clamp_int(round(f0 / hz_per_bin), 1, HALF_FFT - 1)
            i1 = clamp_int(round(f1 / hz_per_bin), i0, HALF_FFT - 1)
            band_ranges.append((i0, i1))

        log_fh = None
        if self.log_path:
            try:
                log_fh = open(self.log_path, "w", encoding="utf-8")
                log_fh.write("time_ms,db,rms,sub,bass,mid,high,kick,snare,piano,drop,agcPeak\n")
                log_fh.flush()
            except Exception:
                log_fh = None

        # Use 512 frames (~94 Hz) when numpy C-FFT is available, else 1024 frames (~47 Hz) to slash pure-Python CPU!
        chunk_frames = 512 if np is not None else 1024
        chunk_bytes = chunk_frames * CHANNELS * 4  # float32le stereo

        try:
            while self.running:
                if not is_spotify_process_running():
                    no_sink_streak = 0
                    self._idle_wait(1.5)
                    continue

                sink_input = find_spotify_sink_input()
                using_isolated = False
                if sink_input:
                    no_sink_streak = 0
                    cmd = [
                        "parec",
                        "--format=float32le",
                        f"--rate={SAMPLE_RATE}",
                        f"--channels={CHANNELS}",
                        "--latency-msec=18",
                        f"--monitor-stream={sink_input}",
                    ]
                    using_isolated = True
                else:
                    # Wait briefly while Spotify is paused/booting before falling back to monitor source
                    no_sink_streak += 1
                    if no_sink_streak < 6:
                        self._idle_wait(0.7)
                        continue
                    mon = get_default_monitor_source()
                    if not mon:
                        self._idle_wait(1.2)
                        continue
                    cmd = [
                        "parec",
                        "--format=float32le",
                        f"--rate={SAMPLE_RATE}",
                        f"--channels={CHANNELS}",
                        "--latency-msec=18",
                        f"--device={mon}",
                    ]

                proc = None
                try:
                    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, bufsize=chunk_bytes * 2)
                    if using_isolated:
                        print(f"[Sago Audio Sync] ISOLATED MODE: Capturing Spotify sink-input #{sink_input} only | {SAMPLE_RATE}Hz", flush=True)
                    else:
                        print("[Sago Audio Sync] Monitor fallback active (waiting for Spotify sink-input to lock)...", flush=True)

                    last_recheck_ms = self.elapsed_ms()
                    unpack_fmt = f"<{chunk_frames * CHANNELS}f"

                    while self.running and proc.poll() is None:
                        buf = proc.stdout.read(chunk_bytes)
                        if not buf or len(buf) < chunk_bytes:
                            break

                        now_ms = self.elapsed_ms()
                        if now_ms - last_recheck_ms > 2000:
                            last_recheck_ms = now_ms
                            cur_si = find_spotify_sink_input()
                            if using_isolated and cur_si != sink_input:
                                break
                            if not using_isolated and (cur_si or not is_spotify_process_running()):
                                break

                        samples = struct.unpack(unpack_fmt, buf)
                        packet_bass_peak = 0.0
                        for f in range(0, len(samples), 2):
                            mono = 0.5 * (samples[f] + samples[f + 1])
                            ring[ring_pos] = mono
                            ring_pos = (ring_pos + 1) & (FFT_SIZE - 1)
                            lp1 += lp_alpha * (mono - lp1)
                            lp2 += lp_alpha * (lp1 - lp2)
                            abs_lp = abs(lp2)
                            if abs_lp > packet_bass_peak:
                                packet_bass_peak = abs_lp

                        has_stream, has_http = self.has_active_consumers(now_ms)
                        if not (has_stream or has_http or log_fh):
                            continue

                        recent_sq = 0.0
                        start_recent = (ring_pos - 512 + FFT_SIZE) & (FFT_SIZE - 1)
                        for i in range(512):
                            s = ring[(start_recent + i) & (FFT_SIZE - 1)]
                            recent_sq += s * s
                        rms = math.sqrt(recent_sq / 512.0)
                        db = 20.0 * math.log10(rms + 1e-6)

                        if rms > 0.012:
                            if rms > ref_rms:
                                ref_rms = ref_rms * 0.90 + rms * 0.10
                            else:
                                ref_rms = max(0.025, ref_rms * 0.9985 + rms * 0.0015)

                        if db < -50.0:
                            td_bass_env *= 0.80
                            self.update_state(0, 0, 0, 0, 0, 0, 0, 0, 0, db, None)
                            if has_stream and (now_ms - last_silent_broadcast_ms >= 140):
                                last_silent_broadcast_ms = now_ms
                                self.broadcast(self.format_json(0, 0, 0, 0, 0, 0, 0, 0, 0, db, None, now_ms))
                            continue

                        inv_fft = 1.0 / (FFT_SIZE * 0.25)
                        if np is not None:
                            ordered = ring[ring_pos:] + ring[:ring_pos]
                            spec = np.abs(np.fft.rfft(np.asarray(ordered, dtype=np.float64) * NP_WINDOW)) * inv_fft
                            for i in range(1, HALF_FFT):
                                cur_mag[i] = float(spec[i])
                        else:
                            for i in range(FFT_SIZE):
                                fft_re[i] = ring[(ring_pos + i) & (FFT_SIZE - 1)] * WINDOW[i]
                                fft_im[i] = 0.0
                            fft_inplace(fft_re, fft_im)
                            for i in range(1, HALF_FFT):
                                cur_mag[i] = math.hypot(fft_re[i], fft_im[i]) * inv_fft

                        frame_max = 0.0
                        raw_sub_sum = 0.0
                        raw_mid_sum = 0.0
                        for i in range(1, HALF_FFT):
                            mag = cur_mag[i]
                            if i <= b_piano_end and mag > frame_max:
                                frame_max = mag
                            if i <= b_sub_end:
                                raw_sub_sum += mag
                            elif b_piano_start <= i <= b_piano_end:
                                raw_mid_sum += mag

                        agc_floor = max(0.055, ref_rms * 0.95)
                        if frame_max > agc_peak:
                            agc_peak = agc_peak * 0.78 + frame_max * 0.22
                        else:
                            agc_peak = max(agc_floor, agc_peak * 0.996)

                        rel_to_ref = rms / max(0.03, ref_rms)
                        loud_gate = clamp((db + 42.0) / 18.0, 0.0, 1.0) * clamp(rel_to_ref * 1.15, 0.0, 1.0)
                        inv_gain = 1.0 / max(agc_floor, agc_peak)

                        acc_sub = acc_bass = acc_mid = acc_high = 0.0
                        bass_flux = piano_flux = snare_flux = 0.0

                        for i in range(1, HALF_FFT):
                            weight = 1.0 if i <= b_bass_end else (1.35 if i <= b_piano_end else 2.1)
                            norm = clamp(cur_mag[i] * inv_gain * weight, 0.0, 1.0)
                            diff = norm - prev_mag[i]
                            prev_mag[i] = norm

                            if i <= b_sub_end:
                                acc_sub += norm
                                if diff > 0:
                                    bass_flux += diff * 1.45
                            elif i <= b_bass_end:
                                acc_bass += norm
                                if diff > 0:
                                    bass_flux += diff
                            if b_piano_start <= i <= b_piano_end:
                                acc_mid += norm
                                if diff > 0:
                                    piano_flux += diff
                            if b_snare_start <= i <= b_snare_end and diff > 0:
                                snare_flux += diff
                            if b_high_start <= i <= b_high_end:
                                acc_high += norm

                        sub = clamp((acc_sub / max(1, b_sub_end)) * loud_gate, 0.0, 1.0)
                        bass = clamp((acc_bass / max(1, b_bass_end - b_sub_end)) * loud_gate, 0.0, 1.0)
                        mid = clamp((acc_mid / max(1, b_piano_end - b_piano_start + 1)) * clamp((db + 46.0) / 16.0, 0.0, 1.0), 0.0, 1.0)
                        high = clamp((acc_high / max(1, b_high_end - b_high_start + 1)) * loud_gate, 0.0, 1.0)

                        td_norm = clamp(packet_bass_peak / max(0.06, ref_rms * 1.85), 0.0, 1.0)
                        td_jump = td_norm - td_bass_env
                        td_bass_env = td_bass_env * 0.35 + td_norm * 0.65 if td_norm > td_bass_env else td_bass_env * 0.80 + td_norm * 0.20
                        td_bass_fast_mean = td_bass_fast_mean * 0.90 + td_bass_env * 0.10

                        norm_bass_flux = bass_flux / max(1, b_bass_end)
                        norm_piano_flux = piano_flux / max(1, b_piano_end - b_piano_start + 1)
                        norm_snare_flux = snare_flux / max(1, b_snare_end - b_snare_start + 1)

                        bass_flux_mean = max(0.018, bass_flux_mean * 0.89 + norm_bass_flux * 0.11)
                        mid_flux_mean = max(0.016, mid_flux_mean * 0.89 + norm_piano_flux * 0.11)
                        high_mid_flux_mean = max(0.014, high_mid_flux_mean * 0.89 + norm_snare_flux * 0.11)

                        raw_sub_avg = raw_sub_sum / max(1, b_sub_end)
                        raw_mid_avg = raw_mid_sum / max(1, b_piano_end - b_piano_start + 1)
                        bass_dominance = raw_sub_avg / max(0.002, raw_sub_avg + raw_mid_avg * 0.85)

                        energy = clamp((sub * 0.34 + bass * 0.30 + mid * 0.24 + high * 0.12) * max(0.35, loud_gate), 0.0, 1.0)
                        fast_rms = fast_rms * 0.65 + rms * 0.35
                        slow_rms_3s = max(0.015, slow_rms_3s * 0.993 + rms * 0.007)
                        slow_sub_3s = slow_sub_3s * 0.993 + sub * 0.007

                        kick = snare = piano = drop = 0.0
                        bass_energy = sub * 0.60 + bass * 0.40

                        td_punch = td_jump > 0.16 and td_norm > td_bass_fast_mean * 1.48 and td_norm > 0.32 and bass_energy > 0.30
                        fft_punch = norm_bass_flux > bass_flux_mean * 1.58 + 0.030 and bass_energy > 0.32
                        if (
                            (td_punch or fft_punch)
                            and db > -20.5
                            and loud_gate > 0.48
                            and bass_dominance > 0.36
                            and (now_ms - last_kick_ms) > 105
                            and (now_ms - last_snare_ms) > 55
                        ):
                            last_kick_ms = now_ms
                            ratio = max(norm_bass_flux / max(0.04, bass_flux_mean * 2.25), td_jump * 2.1)
                            kick = max(0.34, clamp((ratio * 0.42 + bass_energy * 0.58) * loud_gate, 0.0, 1.0))

                        if (
                            kick == 0.0
                            and norm_snare_flux > high_mid_flux_mean * 1.75 + 0.025
                            and db > -26.0
                            and loud_gate > 0.40
                            and (now_ms - last_snare_ms) > 130
                            and (now_ms - last_kick_ms) > 55
                        ):
                            last_snare_ms = now_ms
                            snare = max(0.30, clamp((norm_snare_flux / max(0.04, high_mid_flux_mean * 2.35)) * 0.72 * loud_gate, 0.0, 1.0))

                        if (
                            kick == 0.0
                            and snare == 0.0
                            and norm_piano_flux > mid_flux_mean * 1.55 + 0.017
                            and mid > 0.12
                            and db > -40.0
                            and (now_ms - last_piano_ms) > 130
                            and (now_ms - last_kick_ms) > 180
                        ):
                            last_piano_ms = now_ms
                            soft_scale = clamp((db + 40.0) / 22.0, 0.0, 1.0)
                            piano = max(0.28, clamp((norm_piano_flux / max(0.032, mid_flux_mean * 2.25)) * 0.62 * soft_scale + mid * 0.32, 0.0, 1.0))

                        real_breakdown_surge = (fast_rms > slow_rms_3s * 2.15) and (sub + bass > 0.85) and (slow_sub_3s < 0.24)
                        huge_climax_hit = (db > -8.5) and (sub > 0.65) and (norm_bass_flux > bass_flux_mean * 3.1) and (fast_rms > slow_rms_3s * 1.65)
                        if (
                            kick > 0.60
                            and db > -14.5
                            and loud_gate > 0.75
                            and bass_dominance > 0.40
                            and (now_ms - last_drop_ms) > 6000
                            and (real_breakdown_surge or huge_climax_hit)
                        ):
                            last_drop_ms = now_ms
                            drop = clamp(0.80 + kick * 0.20, 0.0, 1.0)

                        band_gate = clamp((db + 46.0) / 18.0, 0.0, 1.0)
                        for b, (i0, i1) in enumerate(band_ranges):
                            s_band = 0.0
                            for k in range(i0, i1 + 1):
                                s_band += prev_mag[k]
                            bands[b] = clamp((s_band / (i1 - i0 + 1)) * band_gate, 0.0, 1.0)

                        self.update_state(sub, bass, mid, high, energy, kick, snare, piano, drop, db, bands)
                        if has_stream:
                            self.broadcast(self.format_json(sub, bass, mid, high, energy, kick, snare, piano, drop, db, bands, now_ms))

                        if log_fh and (kick > 0 or snare > 0 or piano > 0 or drop > 0 or now_ms - last_log_ms > 250):
                            last_log_ms = now_ms
                            log_fh.write(
                                f"{now_ms},{db:.1f},{rms:.4f},{sub:.2f},{bass:.2f},{mid:.2f},{high:.2f},"
                                f"{kick:.2f},{snare:.2f},{piano:.2f},{drop:.2f},{agc_peak:.3f}\n"
                            )
                            log_fh.flush()
                except Exception as exc:
                    print(f"[Sago Audio Sync] Audio stream reconnecting: {exc}", flush=True)
                    time.sleep(0.8)
                finally:
                    if proc is not None:
                        try:
                            proc.terminate()
                            proc.wait(timeout=1.0)
                        except Exception:
                            try:
                                proc.kill()
                            except Exception:
                                pass
                time.sleep(0.3)
        finally:
            if log_fh:
                log_fh.close()

    def run(self):
        srv4 = self.start_listener("127.0.0.1", socket.AF_INET)
        srv6 = None
        try:
            srv6 = self.start_listener("::1", socket.AF_INET6)
        except Exception:
            pass

        threading.Thread(target=self.audio_loop, daemon=True).start()
        try:
            while self.running:
                time.sleep(0.25)
        except KeyboardInterrupt:
            pass
        finally:
            self.running = False
            self.wake_event.set()
            try:
                srv4.close()
            except Exception:
                pass
            if srv6:
                try:
                    srv6.close()
                except Exception:
                    pass


def main():
    parser = argparse.ArgumentParser(description="Sago UI Linux PipeWire/PulseAudio Sync Bridge")
    parser.add_argument("--port", type=int, default=29771)
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--log", action="store_true")
    args = parser.parse_args()

    if args.check:
        sys.exit(self_check())

    lock_fh = None
    if fcntl is not None:
        uid = os.getuid() if hasattr(os, "getuid") else 0
        runtime_dir = os.environ.get("XDG_RUNTIME_DIR")
        lock_dir = runtime_dir if (runtime_dir and os.path.isdir(runtime_dir)) else "/tmp"
        lock_path = os.path.join(lock_dir, f"sago_ui_audio_sync_{uid}_{args.port}.lock")
        lock_fh = open(lock_path, "w")
        try:
            fcntl.flock(lock_fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            print(f"[Sago Audio Sync] Already running in the background (port {args.port}).")
            sys.exit(0)

    log_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sync-debug.log") if args.log else ""
    print("==================================================")
    print("  Sago UI - Live Linux Audio Sync Bridge (v3)")
    print(f"  PipeWire / PulseAudio Isolation | Port: {args.port}")
    print("  Press Ctrl+C to stop")
    print("==================================================", flush=True)

    server = BridgeServer(args.port, log_file)
    signal.signal(signal.SIGTERM, lambda *_: (setattr(server, "running", False), server.wake_event.set()))
    server.run()


if __name__ == "__main__":
    main()
