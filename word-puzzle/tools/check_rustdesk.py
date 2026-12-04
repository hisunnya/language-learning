#!/usr/bin/env python3
"""真实 WSS 协议验收（stdlib）：密钥拒绝、双向中继、重连、可选限速；不等同于桌面远控验收。"""
from __future__ import annotations

import argparse
import base64
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
import hashlib
import http.client
import os
from pathlib import Path
import socket
import ssl
import struct
import time
import uuid


def varint(value):
    out = bytearray()
    while value > 127:
        out.append((value & 127) | 128)
        value >>= 7
    return bytes(out) + bytes([value])


def field(number, data):
    if isinstance(data, str):
        data = data.encode()
    return varint(number * 8 + 2) + varint(len(data)) + data


class WebSocket:
    def __init__(self, sock):
        self.sock = sock

    def exact(self, size):
        result = bytearray()
        while len(result) < size:
            data = self.sock.recv(size - len(result))
            if not data:
                raise EOFError("WebSocket 已关闭")
            result.extend(data)
        return bytes(result)

    def send(self, data, opcode=2):
        length = len(data)
        header = bytes([0x80 | opcode])
        if length < 126:
            header += bytes([0x80 | length])
        elif length < 65536:
            header += b"\xfe" + struct.pack("!H", length)
        else:
            header += b"\xff" + struct.pack("!Q", length)
        mask = os.urandom(4)
        payload = bytes(value ^ mask[i % 4] for i, value in enumerate(data))
        self.sock.sendall(header + mask + payload)

    def recv(self):
        while True:
            first, second = self.exact(2)
            if not first & 0x80 or second & 0x80:
                raise RuntimeError("验收工具不接受分片或服务端掩码帧")
            length = second & 127
            if length == 126:
                length = struct.unpack("!H", self.exact(2))[0]
            elif length == 127:
                length = struct.unpack("!Q", self.exact(8))[0]
            if length > 1024 * 1024:
                raise RuntimeError("响应帧超出验收上限")
            payload = self.exact(length)
            opcode = first & 15
            if opcode == 8:
                raise EOFError("WebSocket 关闭帧")
            if opcode == 9:
                self.send(payload, 10)
            elif opcode == 2:
                return payload
            elif opcode != 10:
                raise RuntimeError(f"非预期帧：{opcode}")


@contextmanager
def connect(args, path):
    ctx = ssl.create_default_context(cafile=args.ca_file)
    with socket.create_connection((args.connect or args.host, args.port), timeout=15) as raw:
        with ctx.wrap_socket(raw, server_hostname=args.host) as sock:
            sock.settimeout(10)
            nonce = base64.b64encode(os.urandom(16)).decode()
            request = (f"GET {path} HTTP/1.1\r\nHost: {args.host}\r\n"
                       "Connection: Upgrade\r\nUpgrade: websocket\r\n"
                       f"Sec-WebSocket-Key: {nonce}\r\nSec-WebSocket-Version: 13\r\n"
                       "X-Real-IP: 192.0.2.123\r\nX-Forwarded-For: 192.0.2.123\r\n\r\n")
            sock.sendall(request.encode())
            ws = WebSocket(sock)
            headers = bytearray()
            while not headers.endswith(b"\r\n\r\n"):
                headers.extend(ws.exact(1))
                if len(headers) > 16384:
                    raise RuntimeError("握手响应头过大")
            expected = base64.b64encode(hashlib.sha1(
                (nonce + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest())
            if not headers.startswith(b"HTTP/1.1 101 ") or expected not in headers:
                raise RuntimeError(f"{path} 握手失败：{headers.splitlines()[0]!r}")
            yield ws


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def check_http(args):
    count = 0
    for tls, port in ((False, args.http_port), (True, args.port)):
        for method in ("GET", "POST", "OPTIONS"):
            for path in ("/", "/index.html", "/word-puzzle/api/auth/me", "/ws/id",
                         "/ws/relay", "/ws/id/extra", "/ws/relay/extra", "/.env"):
                raw = socket.create_connection((args.connect or args.host, port), timeout=10)
                conn = http.client.HTTPConnection(args.host, port, timeout=10)
                conn.sock = (ssl.create_default_context(cafile=args.ca_file).wrap_socket(
                    raw, server_hostname=args.host) if tls else raw)
                try:
                    conn.request(method, path, headers={"Host": args.host})
                    response = conn.getresponse()
                    require(response.status == 204 and response.read() == b"",
                            f"{tls=} {method} {path} 不是空 204")
                finally:
                    conn.close()
                count += 1
    print(f"普通 HTTP/HTTPS：{count} 项空 204 通过")
    for path in ("/ws/id", "/ws/relay"):
        conn = http.client.HTTPConnection(args.connect or args.host, args.http_port, timeout=10)
        try:
            conn.request("GET", path, headers={"Host": args.host, "Upgrade": "websocket",
                                             "Connection": "Upgrade"})
            response = conn.getresponse()
            require(response.status == 204 and response.read() == b"", "明文升级不应被接受")
        finally:
            conn.close()
    print("明文 WebSocket 升级：拒绝通过")


def check_keys(args, key):
    for supplied, expected in ((key, b"\x5a\x00"), ("invalid-key", b"\x5a\x02\x18\x03"),
                               ("", b"\x5a\x02\x18\x03")):
        with connect(args, "/ws/id") as ws:
            ws.send(field(8, field(1, "probe-" + uuid.uuid4().hex) + field(3, supplied)))
            require(ws.recv() == expected, "hbbs 密钥判定与预期不一致")
    for supplied in ("invalid-key", ""):
        with connect(args, "/ws/relay") as ws:
            ws.send(field(18, field(2, uuid.uuid4().hex) + field(6, supplied)))
            try:
                ws.recv()
            except (EOFError, ConnectionResetError):
                pass
            else:
                raise RuntimeError("hbbr 未拒绝错误/缺失密钥")
    print("hbbs 正确/错误/缺失密钥、hbbr 错误/缺失密钥：通过")


def relay(args, key, chunks=2):
    with connect(args, "/ws/relay") as first, connect(args, "/ws/relay") as second:
        message = field(18, field(2, uuid.uuid4().hex) + field(6, key))
        first.send(message)
        second.send(message)
        payload = os.urandom(65536)
        for _ in range(chunks):
            first.send(payload)
            require(second.recv() == payload, "正向中继数据不一致")
        second.send(b"reverse-relay-probe")
        require(first.recv() == b"reverse-relay-probe", "反向中继数据不一致")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", required=True)
    parser.add_argument("--connect", help="可选连接地址；证书仍按 host 验证")
    parser.add_argument("--port", type=int, default=443)
    parser.add_argument("--http-port", type=int, default=80)
    parser.add_argument("--ca-file")
    parser.add_argument("--key-file", type=Path, required=True)
    parser.add_argument("--throughput", action="store_true")
    parser.add_argument("--single-mbps", type=float, default=10)
    parser.add_argument("--total-mbps", type=float, default=20)
    args = parser.parse_args()
    key = args.key_file.read_text().strip()
    require(len(base64.b64decode(key, validate=True)) == 32, "公钥必须是 32 字节")
    check_http(args)
    check_keys(args, key)
    relay(args, key)
    relay(args, key)
    print("正确密钥双向二进制中继与断线后重新配对：通过")
    if args.throughput:
        for count, limit in ((1, args.single_mbps), (3, args.total_mbps)):
            started = time.monotonic()
            with ThreadPoolExecutor(max_workers=count) as pool:
                futures = [pool.submit(relay, args, key, 192) for _ in range(count)]
                for future in futures:
                    future.result()
            rate = count * 192 * 65536 * 8 / (time.monotonic() - started) / 1_000_000
            print(f"{count} 会话实测合计：{rate:.2f} Mbit/s（上限 {limit:g}）")
            require(rate <= limit * 1.05, "实测吞吐超过限额及 5% 测量容差")
    print("服务端协议验收通过；不代表图像、输入、平台兼容性或 4K/60Hz 已验收")


if __name__ == "__main__":
    main()
