"""Local NetFlow v5 collector. Only aggregated volumes leave this module."""

import asyncio
from collections import Counter, deque
from ipaddress import IPv4Address, IPv4Network
from struct import unpack_from
from time import monotonic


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
        (22, "SSH / file transfer"),
        (3389, "Remote desktop"),
        (3478, "Possible calls / STUN"),
        (3074, "Possible gaming"),
        (8554, "RTSP video"),
        (32400, "Possible media server"),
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
        self.pairs = deque(maxlen=10)
        self.locations = {}
        self.geo_status = "Waiting for location database"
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
            while self.pairs and now - self.pairs[0][0] >= 10:
                self.pairs.popleft()
            self.pairs.append((now, Counter()))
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
            label = category(sp, dp, proto) if proto in (6, 17, 1) else "Other"
            if proto == 17 and 443 in (sp, dp):
                label = "Possible QUIC"
            pair = (str(ips[0]), str(ips[1]), label)
            recent = self.pairs[-1][1]
            if pair in recent or len(recent) < 1024:
                recent[pair] += size
            else:
                values["Omitted detail"] += size
            values[label] += size
            for ip in set(local):
                if len(values) < 2048:
                    values[str(ip)] += size
                    values[(str(ip), label)] += size

    def active_pairs(self):
        while self.pairs and int(monotonic() // 30) - self.pairs[0][0] >= 10:
            self.pairs.popleft()
        pairs = Counter()
        minute = int(monotonic() // 30)
        for ts, bucket in self.pairs:
            if minute - ts < 10:
                pairs.update(bucket)
        return pairs

    def local(self, ip):
        address = IPv4Address(ip)
        return any(address in block for block in self.scopes)

    def lookups(self):
        return {
            ip
            for pair, _ in self.active_pairs().most_common(512)
            for ip in pair[:2]
            if IPv4Address(ip).is_global and not IPv4Address(ip).is_multicast
        }

    def report(self):
        totals = Counter()
        for ts, counts in self.buckets:
            if int(monotonic() // 30) - ts < 10:
                totals.update(counts)
        hints = {}
        for k, _v in totals.most_common():
            if isinstance(k, tuple):
                hints.setdefault(k[0], []).append(k[1])
        links = Counter()
        geography = Counter()
        for (a, b, label), size in self.active_pairs().items():
            left, right = self.local(a), self.local(b)
            if not (left and right):
                remote = b if left else a
                loc = self.locations.get(remote)
                if loc and left:
                    geography[loc] += size
                peer = loc[0] if loc else "External"
                if left:
                    b = "@" + peer
                else:
                    a = "@" + peer
            links[(a, b, label)] += size
        return dict(
            pairs=[[*pair, v] for pair, v in links.most_common(512)],
            places=[[*loc, v] for loc, v in geography.most_common(100)],
            geo_status=self.geo_status,
            partial=len(links) > 512 or bool(totals.get("Omitted detail")),
            state="Receiving" if totals else self.state,
            totals={k: v for k, v in totals.items() if isinstance(k, str)},
            hints=hints,
        )
