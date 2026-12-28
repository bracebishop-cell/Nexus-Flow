"""Local NetFlow v5 collector. Only aggregated volumes leave this module."""

from collections import Counter, deque
from ipaddress import IPv4Address, IPv4Network
from struct import unpack_from
from time import monotonic
import asyncio


def settings(bind, exporter, networks):
    addresses = [IPv4Address(x) for x in (bind, exporter)]
    scopes = [IPv4Network(x.strip()) for x in networks.split(",")]
    if len(scopes) > 16 or any(
        not any(item in block for block in scopes) for item in addresses
    ):
        raise ValueError
    for block in scopes:
        if not any(
            block.subnet_of(IPv4Network(r))
            for r in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")
        ):
            raise ValueError
    return scopes


def category(a, b, proto):
    if proto == 1:
        return "ICMP"
    for port, label in [
        (53, "DNS"),
        (123, "Time"),
        (554, "RTSP video"),
        (445, "File sharing"),
        (1883, "MQTT"),
        (8883, "MQTT"),
        (853, "Encrypted DNS"),
        (51820, "Possible WireGuard"),
        (1935, "Possible streaming"),
        (27015, "Possible gaming"),
        (443, "Encrypted web / other"),
        (80, "Web"),
    ]:
        if port in (a, b):
            return label
    return "Other"


class Collector(asyncio.DatagramProtocol):
    def __init__(self, exporter, scopes):
        self.exporter = exporter
        self.scopes = scopes
        self.buckets = deque(maxlen=10)
        self.recent = deque(maxlen=128)
        self.state = "Waiting for exports"

    def datagram_received(self, data, addr):
        if addr[0] != self.exporter or len(data) < 24:
            return
        version, count = unpack_from("!HH", data)
        if version != 5 or not 1 <= count <= 30 or len(data) != 24 + 48 * count:
            return
        if data[:24] in self.recent:
            return
        self.recent.append(data[:24])
        now = int(monotonic() // 30)
        if not self.buckets or self.buckets[-1][0] != now:
            self.buckets.append((now, Counter()))
        values = self.buckets[-1][1]
        for i in range(24, len(data), 48):
            src, dst, size, sp, dp, proto = unpack_from("!II12xI8xHH2xB", data, i)
            ips = [IPv4Address(src), IPv4Address(dst)]
            local = [ip for ip in ips if any(ip in network for network in self.scopes)]
            if not local:
                continue
            scope = "LAN" if len(local) == 2 else "External"
            values[scope] += size
            label = category(sp, dp, proto)
            values[label] += size
            for ip in set(local):
                if len(values) < 2048:
                    values[str(ip)] += size
                    values[(str(ip), label)] += size

    def report(self):
        totals = Counter()
        for ts, counts in self.buckets:
            if int(monotonic() // 30) - ts < 10:
                totals.update(counts)
        hints = {}
        for k, v in totals.most_common():
            if isinstance(k, tuple):
                hints.setdefault(k[0], []).append(k[1])
        return dict(
            state="Receiving" if totals else self.state,
            totals={k: v for k, v in totals.items() if isinstance(k, str)},
            hints=hints,
        )
