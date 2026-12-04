#!/usr/bin/env python3
"""隔离网络内的健康检查与带宽预警；不输出公钥、设备标识或会话内容。"""
import json
import os
from pathlib import Path
import socket
import time


def command(port, text):
    with socket.create_connection(("127.0.0.1", port), timeout=3) as sock:
        sock.sendall(text.encode())
        chunks = []
        while data := sock.recv(4096):
            chunks.append(data)
        return b"".join(chunks).decode().strip()


def check():
    if command(21115, "rs") != os.environ["RD_RELAY"]:
        raise RuntimeError("hbbs 广播的中继地址不正确")
    for name, cmd in (("TOTAL_BANDWIDTH", "tb"), ("SINGLE_BANDWIDTH", "sb")):
        actual = float(command(21117, cmd).removesuffix("Mb/s"))
        if abs(actual - float(os.environ[name])) > 0.000001:
            raise RuntimeError(f"hbbr 的 {name} 未生效")
    for port in (21118, 21119):
        with socket.create_connection(("127.0.0.1", port), timeout=3) as sock:
            sock.sendall(b"GET / HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\n"
                         b"Connection: Upgrade\r\nSec-WebSocket-Version: 13\r\n"
                         b"Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n")
            if not sock.recv(1024).startswith(b"HTTP/1.1 101 "):
                raise RuntimeError(f"WebSocket 后端 {port} 异常")
    state_file = Path("/run/rustdesk-monitor/traffic.json")
    line = next(x for x in Path("/proc/net/dev").read_text().splitlines() if x.strip().startswith("lo:"))
    current = {"time": time.monotonic(), "tx": int(line.split(":")[1].split()[8]),
               "namespace": os.stat("/proc/self/ns/net").st_ino}
    if state_file.exists():
        previous = json.loads(state_file.read_text())
        if current["namespace"] == previous["namespace"] and current["tx"] >= previous["tx"]:
            # 每份中继数据在隔离回环经过两次；含协议开销，因此这是近似值而非计费数。
            rate = (current["tx"] - previous["tx"]) * 4 / (current["time"] - previous["time"])
            limit = float(os.environ["TOTAL_BANDWIDTH"]) * 1048576
            priority = 4 if rate >= limit * 0.8 else 6
            print(f"<{priority}>rustdesk_bandwidth estimated_mbps={rate / 1e6:.2f} "
                  f"limit_mbps={limit / 1e6:g} near_limit={rate >= limit * 0.8}", flush=True)
    state_file.write_text(json.dumps(current))
    print("<6>rustdesk_health ok", flush=True)


if __name__ == "__main__":
    try:
        check()
    except (OSError, ValueError, RuntimeError, KeyError, StopIteration) as exc:
        print(f"<3>rustdesk_health failed: {exc}", flush=True)
        raise
