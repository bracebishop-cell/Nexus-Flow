"""Run with python -m unittest discover -s tests."""

from pathlib import Path
import sys, unittest

sys.path.insert(
    0, str(Path(__file__).resolve().parents[1] / "custom_components/nexus_flow")
)
import types

sys.modules["nf_test"] = types.ModuleType("nf_test")
sys.modules["nf_test"].__path__ = [sys.path[0]]
from nf_test.network import build, metric, url_ok


def row(name, mac, **extra):
    return dict(
        id="device_tracker." + name,
        source="tplink_deco",
        name=name,
        state="home",
        last=0,
        a=dict(mac=mac, **extra),
    )


class TestHuawei(unittest.TestCase):
    def setUp(self):
        from nf_test.huawei import DOMAIN

        self.mac = "AA:BB:CC:00:11:22"
        self.entry = types.SimpleNamespace(
            entry_id="outdoor",
            unique_id="00aabbccdd01",
            title="Outdoor Huawei",
            options={"host": "192.168.0.7"},
            data={},
            runtime_data=types.SimpleNamespace(data={}, last_update_success=True),
        )
        self.rows = [
            dict(
                id="sensor.demo_" + field,
                entry="outdoor",
                source=DOMAIN,
                uid=self.entry.unique_id + "_" + field,
                a={},
                last=1000,
                reported=1000,
                state=value,
                name=field,
            )
            for field, value in {
                "total_connected": "15",
                "wired_connected": "15",
                "integration_health": "on",
                "last_updated": "1970-01-01T00:16:40+00:00",
                "model_name": "CPE",
                "sw_version": "v2",
            }.items()
        ]
        self.station = dict(
            MacAddress=self.mac,
            HostName="Camera",
            Active="1",
            IpAddress="192.168.0.11;fe80::1",
            AssociatedSsid="Outside",
        )

    def snapshot(self, cfg=None, now=1020):
        from nf_test.huawei import append_access_points

        rows = self.rows.copy()
        append_access_points(rows, [self.entry], now)
        nodes, m = build(rows, cfg or {}, now=now)
        self.assertIsNone(m["download"])
        self.assertEqual(nodes[0]["role"], "router")
        return {n["id"]: n for n in nodes}

    def test_no_phantom_clients(self):
        self.entry.runtime_data.data = {
            "lan_host_info": {"Hosts": {"Host": [self.station]}}
        }
        nodes = self.snapshot()
        self.assertEqual(len(nodes), 2)
        ap = nodes["huawei_ap.outdoor"]
        self.assertEqual(
            (ap["ip"], ap["asset"], ap["role"], ap["parent"]),
            ("192.168.0.7", 13, "ap", "gateway"),
        )
        self.assertTrue(ap["inferred"])
        self.assertEqual(ap["url"], "http://192.168.0.7")
        self.assertEqual(ap["huawei"]["wired_connected"], "15")
        self.assertEqual(ap["huawei"]["integration_health"], "on")
        self.assertEqual(ap["firmware"], "v2")
        self.assertEqual(ap["status"], "Online")

    def test_wifi_and_freshness(self):
        self.entry.runtime_data.data = {
            "wlan_host_list": {"Hosts": {"Host": [self.station]}}
        }
        nodes = self.snapshot()
        cam = next(x for x in nodes.values() if x["role"] == "client")
        self.assertEqual(
            (cam["parent"], cam["link"], cam["ip"]),
            ("huawei_ap.outdoor", "Wi-Fi", "192.168.0.11"),
        )
        self.assertEqual(len(self.snapshot(now=1400)), 2)
        self.entry.runtime_data.last_update_success = False
        self.assertEqual(len(self.snapshot()), 2)
        self.entry.runtime_data.last_update_success = True
        self.station["Active"] = "0"
        self.assertEqual(len(self.snapshot()), 2)

    def test_merge_and_override(self):
        self.rows.append(row("camera", self.mac))
        self.station["InterfaceType"] = "Wireless"
        self.entry.runtime_data.data = {
            "lan_host_info": {"Hosts": {"Host": [self.station]}}
        }
        nodes = self.snapshot()
        self.assertEqual(len(nodes), 3)
        self.assertEqual(nodes["device_tracker.camera"]["parent"], "huawei_ap.outdoor")
        nodes = self.snapshot(
            {
                "devices": {
                    "device_tracker.camera": {"parent": "gateway", "link": "Ethernet"}
                }
            }
        )
        self.assertEqual(nodes["device_tracker.camera"]["parent"], "gateway")
        self.assertEqual(nodes["device_tracker.camera"]["link"], "Ethernet")


class TestNetwork(unittest.TestCase):
    def test_discovery(self):
        main = row("base", "A1-00-00-00-00-01", master=True, device_type="deco")
        node = row(
            "office", "A1-00-00-00-00-02", master=False, deco_mac=main["a"]["mac"]
        )
        client = row(
            "phone",
            "A1-00-00-00-00-03",
            device_type="client",
            deco_mac=node["a"]["mac"],
            connection_type="band5",
            down_kilobytes_per_s=125,
        )
        duplicate = row("alt", "a1:00:00:00:00:03", ip_address="192.0.2.5")
        duplicate["source"] = "mikrotik_router"
        devices, _ = build([duplicate, main, node, client], {})
        self.assertEqual(len(devices), 4)
        self.assertEqual(
            [d["parent"] for d in devices], ["", "gateway", main["id"], node["id"]]
        )
        self.assertEqual(devices[-1]["rates"], [[1.0, "Mbps"], None])
        self.assertEqual(devices[-1]["ip"], "192.0.2.5")

    def test_cycle(self):
        a, b = row("a", ""), row("b", "")
        ds, _ = build(
            [a, b],
            {
                "devices": {
                    a["id"]: {"parent": b["id"], "role": "deco"},
                    b["id"]: {"parent": a["id"], "role": "deco"},
                }
            },
        )
        self.assertFalse(ds[1]["parent"] and ds[2]["parent"])

    def test_units(self):
        for unit, value in [("B/s", 8), ("bit/s", 1), ("kbit/s", 1000), ("GB", None)]:
            m = metric(dict(a={"unit_of_measurement": unit}, state=1000000), True)
            self.assertEqual(m[0] if m else None, value)

    def test_urls(self):
        self.assertTrue(url_ok("https://192.0.2.1:8443/"))
        for url in (
            "javascript:void(0)",
            "data:text/html,abc",
            "http://user:pass@host",
            "http://x:bad",
            "//host",
        ):
            self.assertFalse(url_ok(url))

    def test_missing(self):
        n, m = build([], {})
        self.assertEqual(n[0]["status"], "Unknown")
        self.assertIsNone(m["download"])


def mk(k, v, unit="", entry="ha1", **attrs):
    return dict(
        id="sensor.renamed_" + k.replace("-", "_"),
        name=k,
        uid=entry + "-" + k,
        entry=entry,
        source="mikrotik_extended",
        state=v,
        last=0,
        a=dict(unit_of_measurement=unit, **attrs),
    )


def dec(mac, key, v, unit=""):
    return dict(
        id="sensor.deco_" + key,
        name=key,
        uid=mac + "_" + key,
        source="tplink_deco",
        state=v,
        last=0,
        a=dict(unit_of_measurement=unit),
    )


class SourceTests(unittest.TestCase):
    def test_renamed_sensors_and_failover(self):
        wan = mk("active_wan", "Fibre WAN")
        rx = mk("traffic_rx-ether1", "2000000", "B/s", name="Fibre WAN")
        tx = mk("traffic_tx-ether1", 125, "kB/s", name="Fibre WAN")
        backup = mk("traffic_rx-ether2", 11, "Mbit/s")
        rows = [
            wan,
            rx,
            tx,
            backup,
            mk("system_cpu-load", 54, "%"),
            mk("system_memory-usage", 37, "%"),
            mk("system_temperature", 43, "°C"),
        ]
        nodes, m = build(rows, {})
        self.assertEqual(nodes[0]["status"], "Online")
        self.assertEqual(
            [m[k][0] for k in ("download", "upload", "cpu", "memory", "temperature")],
            [16, 1, 54, 37, 43],
        )
        wan["state"] = "ether2"
        self.assertEqual(build(rows, {})[1]["download"][0], 11)
        self.assertIsNone(build(rows, {})[1]["upload"])
        wan["state"] = "Fibre WAN, ether2"
        self.assertIsNone(build(rows, {})[1]["download"])
        self.assertEqual(
            build(rows, {"map": {"download": rx["id"]}})[1]["download"][0], 16
        )
        self.assertIsNone(
            build(rows + [mk("system_uptime", "unknown", entry="ha2")], {})[1]["cpu"]
        )

    def test_deco_node(self):
        mac = "AC-DC-00-11-22-33"
        node = row(
            "base",
            mac,
            master=True,
            device_type="deco",
            internet_online=True,
            signal_band5=4,
            signal_band2_4=3,
        )
        ds, m = build(
            [
                node,
                dec(mac, "cpu_usage", 23, "%"),
                dec(mac, "down", 250, "kB/s"),
                dec(mac, "backhaul_speed", 867, "Mbit/s"),
            ],
            {},
        )
        self.assertEqual(m["internet"], "Online")
        self.assertEqual(ds[1]["cpu"], [23, "%"])
        self.assertEqual(ds[1]["rates"], [[2, "Mbps"], None])
        self.assertEqual(ds[1]["backhaul"][0], 867)
        self.assertEqual(ds[1]["radio5"], "4")
        self.assertEqual(
            build([node], {"map": {"internet": "binary_sensor.unavailable"}})[1][
                "internet"
            ],
            "Unknown",
        )

    def test_deco_fallback(self):
        r = dec("AB-CD-12-34-56-78", "online", "on")
        r["id"] = "binary_sensor.deco_base"
        self.assertEqual(build([r], {})[0][1]["role"], "deco")
        self.assertEqual(
            len(build([r, row("hub", "AB:CD:12:34:56:78", master=True)], {})[0]), 2
        )

    def test_client_fusion_and_units(self):
        mac = "AB:CD:12:34:56:78"
        host = row(
            "router_host",
            mac,
            interface="bridge1",
            signal_strength=-60,
            tx_rate="300 Mbps",
        )
        host["source"] = "mikrotik_extended"
        host["entry"] = "ha1"
        tx = mk("client_traffic_tx-ab_cd_12_34_56_78", 250, "kB/s", mac_address=mac)
        rx = mk("client_traffic_rx-ab_cd_12_34_56_78", 1000, "kB/s", mac_address=mac)
        nodes, _ = build([host, rx, tx], {})
        self.assertEqual(nodes[1]["rates"], [[8, "Mbps"], [2, "Mbps"]])
        self.assertEqual(nodes[1]["parent"], "gateway")
        sat = row("sat", "01-02-03-04-05-06", master=False)
        phone = row(
            "phone",
            mac.replace(":", "-"),
            deco_mac=sat["a"]["mac"],
            device_type="client",
            down_kilobytes_per_s=125,
        )
        nodes, _ = build([sat, phone, host, tx, rx], {})
        self.assertEqual(len(nodes), 3)
        d = next(n for n in nodes if n["role"] == "client")
        self.assertEqual(d["parent"], sat["id"])
        self.assertEqual(d["rates"][0][0], 1)
        self.assertEqual(d["port"], "bridge1")
        self.assertEqual(d["router_rates"][0][0], 8)


class TrafficTests(unittest.TestCase):
    def setUp(self):
        self.base = row("base", "AA:00:00:00:00:01", master=True)
        self.sat = row(
            "sat", "AA:00:00:00:00:02", master=False, deco_mac=self.base["a"]["mac"]
        )
        self.phone = row(
            "phone",
            "AA:00:00:00:00:03",
            deco_mac=self.sat["a"]["mac"],
            down_kilobytes_per_s=125,
            up_kilobytes_per_s=0,
        )
        self.rows = [self.base, self.sat, self.phone]

    def sensor(self, node, field, value, unit="kB/s"):
        self.rows.append(
            dict(
                id="sensor." + node["name"] + "_" + field,
                source="tplink_deco",
                uid=node["a"]["mac"] + "_" + field,
                state=value,
                name=field,
                last=0,
                a={"unit_of_measurement": unit},
            )
        )

    def flows(self, cfg=None):
        return {n["name"]: n["flow"] for n in build(self.rows, cfg or {})[0]}

    def test_local_subtotals_replace_clients(self):
        self.sensor(self.base, "down", 250)
        self.sensor(self.sat, "down", 125)
        self.sensor(self.sat, "backhaul_speed", 1, "Mbit/s")
        f = self.flows()
        self.assertEqual(f["base"]["rates"], [[3, "Mbps"], [0, "Mbps"]])
        self.assertEqual(f["base"]["sources"], ["Estimated", "Partial estimate"])
        self.assertEqual(f["base"]["top"], [self.phone["id"]])
        self.assertEqual(f["sat"]["load"], 100)
        self.assertEqual(f["MikroTik"]["rates"], [None, None])

    def test_offline_and_unknown(self):
        self.phone["state"] = "not_home"
        self.assertEqual(self.flows()["sat"]["rates"], [None, None])
        self.sensor(self.sat, "down", 0)
        self.assertEqual(self.flows()["sat"]["rates"][0], [0, "Mbps"])
        self.sat["state"] = "not_home"
        self.assertEqual(self.flows()["base"]["rates"], [None, None])

    def test_port_override(self):
        self.sensor(self.sat, "port", 2000000, "B/s")
        self.sensor(self.sat, "total", 2000000, "B")
        cfg = {
            "devices": {
                self.sat["id"]: {
                    "down_sensor": "sensor.sat_port",
                    "up_sensor": "sensor.sat_total",
                }
            }
        }
        f = self.flows(cfg)
        self.assertEqual(f["sat"]["rates"], [[16, "Mbps"], None])
        self.assertEqual(f["base"]["rates"], [[16, "Mbps"], None])

    def test_history(self):
        from nf_test.traffic import LinkHistory

        h = LinkHistory()
        nodes = build(self.rows, {})[0]
        for t in range(0, 7200, 60):
            h.sample(nodes, t)
        h.attach(nodes, 7199)
        self.assertEqual(len(nodes[1]["flow"]["history"]), 60)
        nodes[1]["parent"] = "other"
        h.attach(nodes, 7199)
        self.assertFalse(nodes[1]["flow"]["history"])


class SensorOnlyMesh(unittest.TestCase):
    def setUp(self):
        self.rows = []
        for i in range(4):
            mac = f"AA:00:00:00:00:{i:02X}"
            fields = {"online": "on", "down": 125}
            if not i:
                fields.update(operating_mode="AP", total_down=500, internet_online="on")
            for key, value in fields.items():
                domain = "binary_sensor" if "online" in key else "sensor"
                self.rows.append(
                    dict(
                        id=f"{domain}.node{i}_{key}",
                        uid=mac + "_" + key,
                        name=f"Node {i}",
                        source="tplink_deco",
                        state=value,
                        last=0,
                        a={"unit_of_measurement": "kB/s"},
                    )
                )

    def test_four_links(self):
        nodes, m = build(self.rows, {})
        self.assertEqual(m["internet"], "Online")
        self.assertEqual(
            [n["parent"] for n in nodes],
            ["", "gateway"] + ["binary_sensor.node0_online"] * 3,
        )
        self.assertEqual(nodes[1]["flow"]["rates"][0], [4, "Mbps"])
        self.assertTrue(all(n.get("inferred") for n in nodes[2:]))

    def test_manual_parent_and_unassigned(self):
        nodes, _ = build(
            self.rows,
            {
                "devices": {
                    "binary_sensor.node1_online": {"parent": "none"},
                    "binary_sensor.node2_online": {
                        "parent": "binary_sensor.node3_online"
                    },
                }
            },
        )
        nodes = sorted(nodes[1:], key=lambda n: n["id"])
        self.assertEqual(nodes[1]["parent"], "")
        self.assertEqual(nodes[2]["parent"], nodes[3]["id"])
        self.assertNotIn("inferred", nodes[2])

    def test_restored_tracker(self):
        self.rows.append(
            dict(
                id="device_tracker.restored",
                uid="AA:00:00:00:00:03",
                name="Restored",
                source="tplink_deco",
                state="unavailable",
                last=0,
                a={},
            )
        )
        nodes, _ = build(self.rows, {})
        self.assertEqual(len(nodes), 5)
        self.assertEqual(nodes[-1]["role"], "deco")
        self.assertEqual(nodes[-1]["status"], "Online")
        self.assertTrue(nodes[-1]["parent"])


class LiveClients(unittest.TestCase):
    def test_recovery_roaming_and_missing_entity(self):
        from nf_test.sources import live_clients
        from types import SimpleNamespace as Data

        main = row("root", "AA:00:00:00:00:01", master=True)
        sat = row("office", "AA:00:00:00:00:02", master=False)
        mac = "AA:00:00:00:00:08"
        record = row("phone", mac)
        record.update(
            entry="test",
            state="unavailable",
            uid=mac,
            a={"restored": True},
            name="Office Deco Galaxy-A07",
        )
        client = Data(
            name="Galaxy-A07",
            online=True,
            deco_mac=sat["a"]["mac"],
            down_kilobytes_per_s=125,
        )
        coordinator = Data(last_update_success=True, data={mac: client})

        def read(existing):
            rows = [main, sat, *existing]
            live_clients(rows, {"test": {"clients": coordinator}})
            return build(rows, {})[0]

        devices = read([record])
        self.assertEqual(len(devices), 4)
        phone = next(d for d in devices if d["role"] == "client")
        self.assertEqual(
            (phone["name"], phone["asset"], phone["parent"], phone["status"]),
            ("Galaxy-A07", 3, sat["id"], "Online"),
        )
        client.deco_mac = main["a"]["mac"]
        self.assertEqual(
            next(d for d in read([]) if d["role"] == "client")["parent"], main["id"]
        )
        client.ambiguous_deco_macs = ["a", "b"]
        self.assertFalse(next(d for d in read([]) if d["role"] == "client")["parent"])
        coordinator.last_update_success = False
        self.assertEqual(len(read([])), 3)


class WanAddressTests(unittest.TestCase):
    def setUp(self):
        self.rows = [
            mk("active_wan", "Fiber"),
            mk("ip_address-lan", "192.168.1.1", interface="bridge"),
            mk("ip_address-fiber", "192.0.2.44/24", interface="fiber"),
        ]

    def test_match_and_manual(self):
        self.assertEqual(build(self.rows, {})[1]["sources"]["isp"]["ip"], "192.0.2.44")
        isp = build(self.rows, {"isp_name": "Test ISP", "wan_ip": "2001:db8::2"})[1][
            "sources"
        ]["isp"]
        self.assertEqual(isp, dict(ip="2001:db8::2", name="Test ISP", source="Manual"))

    def test_ambiguous(self):
        self.rows.append(mk("ip_address-fiber2", "192.0.2.45", interface="fiber"))
        self.assertFalse(build(self.rows, {})[1]["sources"]["isp"]["ip"])
        self.rows[0]["state"] = "Fiber,Backup"
        self.assertFalse(build(self.rows, {})[1]["sources"]["isp"]["ip"])

    def test_disabled_and_fallback(self):
        self.rows[2]["a"]["disabled"] = True
        self.assertFalse(build(self.rows, {})[1]["sources"]["isp"]["ip"])
        self.rows.append(mk("cloud_public_address", "198.51.100.1"))
        self.assertEqual(
            build(self.rows, {})[1]["sources"]["isp"]["ip"], "198.51.100.1"
        )
        from nf_test.sources import wan_address

        for bad in ("not an address", "127.0.0.1", "0.0.0.0", "::", "fe80::1"):
            self.assertFalse(wan_address(bad))


from nf_test.health import Health
from nf_test.profiles import classify, identify
from nf_test.router import normalize, append_hosts, read_tables


class DeviceTests(unittest.TestCase):
    def test_link_counters(self):
        health = Health()
        devices, metrics = build([row("phone", "02:00:00:00:00:01")], {})
        cfg = {"devices": {"device_tracker.phone": {"health_port": "ether3"}}}

        def sample(t, count, up="on", mapping=cfg):
            records = [
                mk("rx-error-ether3", count),
                mk("interface-connection-ether3", up),
            ]
            health.assess(devices, metrics, mapping, records, {}, t, True)
            return devices[-1]["health"]

        self.assertEqual(sample(1, 415)["grade"], "OK")
        self.assertEqual(sample(16, 420)["issues"], ["5 new errors"])
        self.assertEqual(sample(31, 421, mapping={})["grade"], "Unknown")
        self.assertEqual(sample(46, 0, "off")["grade"], "Down")
        self.assertEqual(sample(61, 0)["grade"], "Warning")
        self.assertEqual(sample(362, 0)["grade"], "OK")

    def test_signal(self):
        nodes, metrics = build([row("mobile", "02:00:00:00:00:01")], {})
        health = Health()
        for signal, grade in [
            ("-81 dBm", "Warning"),
            (-52, "OK"),
            ("unknown", "Unknown"),
        ]:
            nodes[-1]["signal"] = signal
            health.assess(
                nodes,
                metrics,
                {},
                [],
                {"ports": [{"name": "ether2", "rx-drop": ""}]},
                10,
                True,
            )
            self.assertEqual(nodes[-1]["health"]["grade"], grade)

    def test_reader(self):
        mac = "00:15:5D:00:00:01"

        def api(path, **args):
            self.assertTrue(path.endswith("/print"))
            self.assertEqual(list(args), [".proplist"])
            if "wireless" in path:
                raise ValueError()
            if "lease" in path:
                return [{"mac-address": mac, "status": "bound", "host-name": "laptop"}]
            if "bridge" in path:
                return [
                    {"mac-address": mac, "on-interface": "ether2"},
                    {"mac-address": "00:15:5D:00:00:02", "local": True},
                ]
            return []

        tables = read_tables(api, ValueError)
        self.assertEqual(set(tables), {"neighbors", "leases", "arp", "bridge", "wifi", "ports", "capsman"})
        hosts = normalize(tables)
        self.assertEqual(len(hosts), 1)
        self.assertEqual(hosts["00155d000001"]["bridge_port"], "ether2")
        rows = []
        append_hosts(rows, hosts)
        nodes, _ = build(rows, {})
        self.assertEqual(nodes[-1]["status"], "Unknown")
        self.assertEqual(nodes[-1]["name"], "laptop")
        tables["wifi"] = [{"mac-address": mac, "interface": "wifi1", "signal": -50}]
        self.assertTrue(normalize(tables)["00155d000001"]["online"])
        rows = [row("local", mac)]
        append_hosts(rows, hosts)
        self.assertEqual(len(rows), 1)

    def test_memory(self):
        rows = [
            row("den", "02:00:00:00:00:03", master=True, device_type="deco"),
            row("office", "02:00:00:00:00:04", master=False, device_type="deco"),
            row("Galaxy-A07", "02:00:00:00:00:01", connection_type="band5"),
            row("second", "02:00:00:00:00:02", connection_type="wired"),
        ]
        nodes, metrics = build(rows, {})
        a, b = [n for n in nodes if n["role"] == "client"]
        b["name"] = a["name"]
        book = {}

        def sample(t):
            Health().assess(nodes, metrics, {}, rows, {}, t, True)
            identify(
                nodes,
                rows,
                {},
                {},
                {},
                lambda _: self.fail("private OUI"),
                {},
                book,
                "2026-01-01",
                t,
                True,
            )

        a["parent"] = "device_tracker.den"
        a["flow"]["rates"] = [[8, "Mbps"], None]
        sample(100)
        self.assertEqual(a["medium"], "Wi-Fi")
        self.assertEqual(b["medium"], "Ethernet")
        self.assertEqual(a["kind"], "Phone")
        self.assertEqual(a["similar"][0]["mac"], b["mac"])
        a["parent"] = "device_tracker.office"
        a["ip"] = "192.0.2.10"
        sample(115)
        sample(250)
        self.assertEqual(a["profile"]["today"][0], 15)
        self.assertEqual(a["profile"]["since"], 250)
        self.assertTrue(any("Moved" in x for _, x in a["profile"]["history"]))
        self.assertEqual(classify("Office._ipp._tcp")[0], "Printer")


class InsightsTests(unittest.TestCase):
    def setUp(self):
        from nf_test.insights import observe

        self.observe = observe
        self.data = {"cfg": {"intel": {"download": 100, "upload": 20}}}
        self.rows = [
            row("office", "02:00:00:00:00:03", master=True, device_type="deco"),
            row(
                "phone",
                "02:00:00:00:00:04",
                connection_type="band5",
                deco_mac="02:00:00:00:00:03",
            ),
        ]
        self.nodes, self.metrics = build(self.rows, {})
        self.nodes[0]["status"] = "Online"
        self.metrics.update(
            internet="Online",
            download=[2, "Mbps"],
            upload=[1, "Mbps"],
            latency=[10, "ms"],
        )
        for n in self.nodes:
            n["medium"] = "Wi-Fi"
        self.client = next(n for n in self.nodes if n["role"] == "client")
        self.base = next(n for n in self.nodes if n["role"] == "main")
        self.client["flow"]["rates"] = [[1, "Mbps"], [0, "Mbps"]]

    def sample(self, i):
        from datetime import datetime, timedelta

        Health().assess(
            self.nodes, self.metrics, {}, self.rows, {}, 1000 + i * 60, True
        )
        return self.observe(
            self.data,
            self.nodes,
            self.metrics,
            self.rows,
            1000 + i * 60,
            datetime(2026, 1, 1) + timedelta(minutes=i),
        )

    def test_baseline(self):
        for i in range(30):
            self.client["signal"] = -50
            self.sample(i)
        self.client["flow"]["rates"][1] = [9, "Mbps"]
        self.assertIn("Unusual upload", str(self.sample(30)["findings"]))
        self.client["signal"] = -82
        self.base["signal"] = -83
        for i in range(31, 36):
            r = self.sample(i)
        for phrase in [
            "Signal deteriorating",
            "Possible sticky client",
            "Weak mesh backhaul",
        ]:
            self.assertIn(phrase, str(r["findings"]))
        self.assertNotIn("Possible sticky client", str(self.sample(50)["findings"]))

    def test_isp(self):
        for i in range(5):
            self.sample(i)
        self.metrics.update(download=[90, "Mbps"], latency=[85, "ms"])
        for i in range(5, 10):
            r = self.sample(i)
        self.assertIn("Possible bufferbloat", str(r["findings"]))
        self.metrics.update(internet="Offline")
        self.sample(10)
        self.metrics.update(internet="Online")
        r = self.sample(11)
        self.assertEqual(r["outages"][0]["end"] - r["outages"][0]["start"], 60)
        self.assertEqual(r["days"]["2026-01-01"]["down"], 1)
        self.sample(31 * 1440)
        self.assertEqual(len(self.data["memory"]["days"]), 1)

    def test_monitor(self):
        self.client["status"] = "Offline"
        self.assertFalse(self.sample(0)["new"])
        self.client["status"] = "Online"
        self.base["status"] = "Offline"
        self.data["cfg"]["intel"].update(
            streams={self.client["id"]: "sensor.fps"}, Power=["binary_sensor.grid"]
        )
        self.rows.append(
            dict(
                id="sensor.fps",
                source="frigate",
                state="0",
                name="Camera",
                a={"unit_of_measurement": "fps"},
            )
        )
        r = self.sample(1)
        self.assertIn(self.client["id"], r["faults"][self.base["id"]])
        self.assertIn("check stream", str(r["findings"]))
        self.assertTrue(r["new"])
        self.assertFalse(self.sample(2)["new"])
        self.assertEqual(len(self.data["memory"]["frames"]), 2)

    def test_udp(self):
        from nf_test.flows import Collector, settings
        from struct import pack_into
        import json

        with self.assertRaises(ValueError):
            settings("0.0.0.0", "10.0.0.1", "0.0.0.0/0")
        c = Collector("10.0.0.1", settings("10.0.0.3", "10.0.0.1", "10.0.0.0/24"))
        packet = bytearray(120)
        pack_into("!HH", packet, 0, 5, 2)
        for i, target in enumerate([0x0A000003, 0xC0000203]):
            pack_into(
                "!II12xI8xHH2xB",
                packet,
                24 + i * 48,
                0x0A000002,
                target,
                1000,
                554,
                46000,
                6,
            )
        c.datagram_received(bytes(packet), ("10.0.0.9", 999))
        c.datagram_received(bytes(packet[:-1]), ("10.0.0.1", 999))
        self.assertFalse(c.report()["totals"])
        for _ in range(2):
            c.datagram_received(bytes(packet), ("10.0.0.1", 999))
        self.assertEqual(c.report()["totals"]["External"], 1000)
        self.assertEqual(c.report()["totals"]["LAN"], 1000)
        self.assertEqual(c.report()["hints"]["10.0.0.2"], ["RTSP video"])
        self.assertNotIn("192.0.2.3", json.dumps(c.report()))


class NetworkSetupTests(unittest.TestCase):
    def setUp(self):
        self.phone = row("phone", "02:11:22:33:44:55", down_kilobytes_per_s=125)
        self.opts = {
            "static.sw": dict(
                name="Switch",
                static=True,
                role="switch",
                parent="gateway",
                port_out="ether2",
                port_in="1",
                speed=1000,
            ),
            "static.ap": dict(
                name="AP",
                static=True,
                role="ap",
                parent="static.sw",
                port_out="2",
                link="Ethernet",
            ),
            self.phone["id"]: dict(parent="static.ap", link="Wi-Fi"),
        }
        self.cfg = {"devices": self.opts}

    def test_router_transport(self):
        from unittest.mock import MagicMock, patch
        from nf_test.router import fetch

        lib = MagicMock()
        exceptions = MagicMock()
        exceptions.TrapError = exceptions.MultiTrapError = RuntimeError
        opts = dict(host="192.168.8.1", username="reader", password="test", port=8729)
        with patch.dict(
            sys.modules, {"librouteros": lib, "librouteros.exceptions": exceptions}
        ):
            fetch(dict(opts, plain_api=True))
            self.assertEqual(lib.connect.call_args.kwargs["port"], 8728)
            self.assertNotIn("ssl_wrapper", lib.connect.call_args.kwargs)
            lib.connect.return_value.close.assert_called_once()
            for host in (
                "8.8.8.8",
                "router.local",
                "127.0.0.1",
                "192.168.8.1:8728",
                "169.254.1.1",
            ):
                with self.assertRaises(ValueError):
                    fetch(dict(opts, host=host, plain_api=True))
            lib.connect.assert_called_once()
            fetch(opts)
            self.assertEqual(lib.connect.call_args.kwargs["port"], 8729)
            wrapper = lib.connect.call_args.kwargs["ssl_wrapper"]
            self.assertTrue(wrapper.func.__self__.check_hostname)
            self.assertEqual(wrapper.keywords["server_hostname"], opts["host"])
            lib.connect.side_effect = OSError("TLS failed")
            with self.assertRaises(OSError):
                fetch(opts)
            self.assertEqual(lib.connect.call_count, 3)

    def test_port_samples(self):
        from nf_test.router import sample_rates

        prev = {"ports": [{"name": "desk", "rx-byte": 200, "tx-byte": 100}]}
        tables = {
            "ports": [
                {
                    "name": "desk",
                    "default-name": "ether2",
                    "rx-byte": 10000200,
                    "tx-byte": 20000100,
                    "running": True,
                }
            ]
        }
        sample_rates(prev, tables, 10)
        nodes, metrics = build([self.phone], self.cfg, tables=tables)
        Health().assess(nodes, metrics, self.cfg, [self.phone], tables, 100, True)
        sw = next(n for n in nodes if n["id"] == "static.sw")
        self.assertEqual(sw["flow"]["rates"], [[16, "Mbps"], [8, "Mbps"]])
        self.assertEqual(sw["health"]["port"], "desk")
        self.assertNotEqual(nodes[-1].get("role"), "router")
        sample_rates(tables, prev, 10)
        self.assertNotIn("rx_rate", prev["ports"][0])
        sample_rates({"ports": [{"name": "desk", "rx-byte": 0}]}, prev, 130)
        self.assertNotIn("rx_rate", prev["ports"][0])

    def test_auto_ping(self):
        from nf_test.probes import Probes

        ip = "192.168.88.20"
        rows = [
            dict(
                id="sensor." + key,
                source="ping",
                state="0",
                ping_key=key,
                ping_host=ip,
                reported=990,
                a={"unit_of_measurement": unit},
            )
            for key, unit in [
                ("round_trip_time_avg", "ms"),
                ("round_trip_time_max", "ms"),
                ("loss", "%"),
            ]
        ]
        self.opts["static.sw"]["ip"] = ip
        nodes, metrics = build(rows, self.cfg)
        Health().assess(nodes, metrics, self.cfg, rows, {}, 1000, True)
        sw = next(n for n in nodes if n["id"] == "static.sw")
        check = Probes()
        check.attach(nodes, self.opts, rows, 1000, metric)
        self.assertEqual(sw["probe"]["latency_source"], "sensor.round_trip_time_avg")
        self.assertEqual(sw["probe"]["loss"], 0)
        check.attach(nodes, self.opts, rows, 1500, metric)
        self.assertFalse(sw["probe"])
        nodes[0]["ip"] = ip
        check.attach(nodes, self.opts, rows, 1000, metric)
        self.assertFalse(sw["probe"])

    def test_shared_port(self):
        rows = [
            dict(
                id="sensor.test",
                uid="mt-traffic-tx-ether2",
                entry="mt",
                source="mikrotik_extended",
                name="Traffic",
                state="12",
                a={"unit_of_measurement": "Mbps"},
            )
        ]
        nodes, _ = build(rows + [self.phone], self.cfg)
        sw = next(n for n in nodes if n["id"] == "static.sw")
        self.assertEqual(sw["flow"]["rates"][0][0], 12)
        self.assertFalse(
            any(x.get("port_rates") for x in nodes if x["role"] == "client")
        )
        del self.opts["static.sw"]["port_out"]
        nodes, _ = build(rows + [self.phone], self.cfg)
        self.assertFalse(any(x.get("port_rates") for x in nodes))

    def test_static_tree(self):
        from nf_test.probes import validate

        nodes, _ = build([self.phone], self.cfg)
        validate(self.cfg, nodes)
        idx = {n["id"]: n for n in nodes}
        sw = idx["static.sw"]
        self.assertEqual(sw["flow"]["tracked"], 1)
        self.assertEqual(sw["flow"]["rates"][0][0], 1)
        self.assertEqual(sw["flow"]["load"], 0.1)
        self.assertEqual(idx[self.phone["id"]]["parent"], "static.ap")
        self.assertEqual(sw["status"], "Unknown")

    def test_conflicts(self):
        from nf_test.probes import validate

        nodes, _ = build([self.phone], self.cfg)
        for value in [
            dict(port_in="2"),
            dict(parent="static.ap"),
            dict(mac=self.phone["a"]["mac"]),
            dict(ip="8.8.8.8", ping=True),
        ]:
            cfg = {
                "devices": {
                    **self.opts,
                    "static.sw": {**self.opts["static.sw"], **value},
                }
            }
            with self.assertRaises(ValueError):
                validate(cfg, nodes)

    def test_freshness(self):
        self.phone["reported"] = 1000
        self.phone["state"] = "not_home"
        newer = row("other", "02-11-22-33-44-55", ip_address="192.0.2.9")
        newer.update(source="another_platform", reported=1600)
        nodes, _ = build([self.phone, newer], {}, now=1600)
        self.assertEqual(len(nodes), 2)
        self.assertEqual(nodes[1]["status"], "Online")
        self.assertEqual(nodes[1]["hive"]["status"]["other"][0][1], "Offline")
        newer["a"]["restored"] = True
        self.assertEqual(
            build([self.phone, newer], {}, now=1600)[0][1]["status"], "Offline"
        )

    def test_static_sensor(self):
        from nf_test.probes import Probes

        opt = self.opts["static.sw"]
        opt.update(latency_sensor="sensor.delay", loss_sensor="sensor.loss")
        rows = [
            dict(
                id="sensor.delay",
                source="ping",
                state="12",
                a={"unit_of_measurement": "ms"},
            ),
            dict(
                id="sensor.loss",
                source="ping",
                state="0",
                a={"unit_of_measurement": "%"},
            ),
        ]
        nodes, metrics = build(rows, self.cfg)
        Health().assess(nodes, metrics, self.cfg, rows, {}, 1000, True)
        Probes().attach(nodes, self.opts, rows, 1000, metric)
        n = next(x for x in nodes if x["id"] == "static.sw")
        self.assertEqual(n["probe"]["latency"], 12)
        self.assertEqual(n["probe"]["loss"], 0)
        self.assertEqual(n["health"]["grade"], "OK")

    def test_ping_outcomes(self):
        import asyncio
        from unittest.mock import AsyncMock, patch
        from nf_test.probes import Probes

        stub = types.ModuleType("icmplib")
        stub.ICMPLibError = OSError
        stub.SocketPermissionError = PermissionError
        opt = self.opts["static.sw"]
        opt.update(ping=True, ip="192.168.1.5")
        probes = Probes()
        with patch.dict(sys.modules, {"icmplib": stub}):
            for count, loss in [(3, 0), (2, 33.3), (0, 100)]:
                stub.async_ping = AsyncMock(
                    return_value=types.SimpleNamespace(
                        packets_received=count, packets_sent=3, avg_rtt=8.7
                    )
                )
                asyncio.run(probes.run(self.opts))
                sample = probes.results["static.sw"]
                self.assertEqual(sample["loss"], loss)
                self.assertEqual(sample["latency"], 8.7 if count else None)
                self.assertEqual(stub.async_ping.await_count, 1)
            stub.async_ping = AsyncMock(side_effect=PermissionError())
            asyncio.run(probes.run(self.opts))
            self.assertNotIn("loss", probes.results["static.sw"])
            self.assertIn("error", probes.results["static.sw"])


class TestModelHints(unittest.TestCase):
    def detect(self, mac, vendor, name="Unknown", model="", manual=None):
        rows = [row(name, mac, device_model=model)]
        cfg = (
            {"devices": {rows[0]["id"]: {"asset": manual}}}
            if manual is not None
            else {}
        )
        nodes, metrics = build(rows, cfg)
        Health().assess(nodes, metrics, cfg, rows, {}, 150, True)
        identify(
            nodes, rows, {}, {}, {}, lambda m: vendor, cfg, {}, "2026-01-01", 150, True
        )
        return nodes[-1]

    def test_vendor_hint(self):
        n = self.detect("00:09:BF:22:33:44", "Nintendo Co., Ltd.")
        self.assertEqual((n["asset"], n["confidence"]), (9, "Vendor hint"))
        self.assertIn("Nintendo", n["model_reason"])

    def test_ambiguous_and_private(self):
        self.assertEqual(self.detect("00:11:22:33:44:55", "Samsung")["asset"], 16)
        self.assertEqual(self.detect("02:09:BF:22:33:44", "Nintendo")["asset"], 16)
        self.assertEqual(self.detect("00:11:22:33:44:55", "SonoSite")["asset"], 16)

    def test_stronger_evidence(self):
        self.assertEqual(
            self.detect("00:11:22:33:44:55", "Espressif", "Unknown", "IPCamera")[
                "asset"
            ],
            8,
        )
        self.assertEqual(
            self.detect("00:11:22:33:44:55", "Espressif", "Unknown", "IPCamera", 14)[
                "asset"
            ],
            14,
        )
        for text, expected in [
            ("Android TV", 4),
            ("Galaxy Tab", 6),
            ("SM-A075F", 3),
            ("HomePod", 15),
            ("OptiPlex", 14),
            ("TL-SG108", 12),
        ]:
            self.assertEqual(classify(text)[1], expected)


class TestOperations(unittest.TestCase):
    def setUp(self):
        from datetime import datetime
        from nf_test import profiles, insights, operations
        self.ops = operations
        self.cfg = {"devices": {"static.p": {"role": "switch", "static": True, "name": "PoE switch", "parent": "gateway"}}}
        self.nodes, self.m = build([], self.cfg, now=5000)
        Health().assess(self.nodes, self.m, self.cfg, [], {}, 5000, True)
        profiles.identify(self.nodes, [], {}, {}, {}, lambda m: None, self.cfg, {}, "2026-12-28", 5000, True)
        self.m["intel"] = insights.observe({"cfg": self.cfg}, self.nodes, self.m, [], 5000, datetime.fromtimestamp(5000))
        self.mem = {}

    def sample(self, t, commit=True):
        for n in self.nodes:
            n["health"].update(issues=[], grade="Unknown")
        self.ops.annotate(self.nodes, self.m, [], self.cfg, self.mem, t, commit, 1)
        return self.ops.outputs(self.nodes, self.m)

    def test_unknown_is_not_a_good_reading(self):
        result = self.sample(5000)
        self.assertIsNone(result["dns"])
        self.assertIsNone(result["weakest"])
        self.assertEqual(len(result), 17)
        self.assertEqual(self.nodes[1]["asset"], 20)

    def test_trend_and_path_reset(self):
        n = self.nodes[1]
        n["health"]["port"] = "ether2"
        for i in range(7):
            self.m["ports"]["ether2"] = {"up": bool(i%2)}
            n["probe"] = {"latency": 12*i}
            result = self.sample(5000+i*60)
        self.assertTrue(result["degraded"])
        self.assertEqual(n["quality"]["jitter"], 12)
        self.assertIn("Port flapping", n["quality"]["trend"])
        self.assertIn("Rising delay", n["quality"]["trend"])
        self.assertEqual(self.m["operations"]["incidents"][0][0], n["id"])
        n["health"]["port"] = "ether3"
        self.sample(5420)
        self.assertIsNone(n["quality"]["jitter"])

    def test_hourly_comparison_and_private_config(self):
        self.m["latency"] = [10,"ms"]
        for i in range(32):
            self.sample(5000+i*60)
        self.m["latency"] = [100,"ms"]
        self.sample(7000,False)
        self.assertTrue(self.m["operations"]["baseline"])
        self.assertEqual(len(self.mem["wan_hours"]["1"]["latency"]), 32)
        event = self.ops.changes({}, {"intel": {"dns":"internal.example"}}, 1)
        self.assertNotIn("internal.example", str(event))

    def test_manual_model_and_names(self):
        from nf_test import profiles
        import json
        line = (Path(sys.path[0])/"www/studio.js").read_text().splitlines()[0]
        self.assertEqual(json.loads(line.split("=",1)[1]), list(profiles.MODELS))
        cfg = self.cfg
        cfg["devices"]["static.p"]["asset"] = 31
        nodes,_ = build([],cfg,now=5000)
        profiles.identify(nodes, [], {}, {}, {}, lambda m: None, cfg, {}, "2026-12-28", 5000, True)
        self.assertEqual(nodes[1]["asset"],31)


class TestIntelligence(unittest.TestCase):
    def test_neighbor(self):
        mac = "00:15:5D:00:00:33"
        tables = {
            "neighbors": [
                {
                    "mac-address": mac,
                    "interface": "ether2,bridge",
                    "board": "CRS326",
                    "identity": "Office",
                    "discovered-by": "lldp",
                }
            ],
            "ports": [{"name": "ether2", "type": "ether"}],
        }
        hosts = normalize(tables)
        rows = []
        append_hosts(rows, hosts)
        nodes, _ = build(rows, {}, hosts, 2000, tables)
        n = nodes[-1]
        self.assertEqual(
            (n["role"], n["parent"], n["neighbor_port"]),
            ("switch", "gateway", "ether2"),
        )
        cfg = {"devices": {n["id"]: {"parent": "none", "role": "client"}}}
        fixed = build(rows, cfg, hosts, 2000, tables)[0][-1]
        self.assertEqual((fixed["role"], fixed["parent"]), ("client", ""))
        tables["neighbors"] *= 2
        self.assertNotIn("neighbor_port", build(rows, {}, hosts, 2000, tables)[0][-1])

    def test_remote_addresses_stay_private(self):
        from nf_test.flows import Collector, settings
        from struct import pack_into
        import json

        c = Collector("10.0.0.1", settings("10.0.0.3", "10.0.0.1", "10.0.0.0/24"))
        data = bytearray(168)
        pack_into("!HH", data, 0, 5, 3)
        for i, (a, b) in enumerate(
            [
                (0x0A000002, 0x08080808),
                (0x08080808, 0x0A000002),
                (0x0A000002, 0x0A000003),
            ]
        ):
            pack_into("!II12xI8xHH2xB", data, 24 + i * 48, a, b, 200, 12345, 443, 17)
        c.datagram_received(bytes(data), ("10.0.0.1", 99))
        self.assertEqual(c.lookups(), {"8.8.8.8"})
        c.locations = {"8.8.8.8": ("US", 40, -100)}
        report = c.report()
        self.assertNotIn("8.8.8.8", json.dumps(report))
        self.assertEqual(report["places"], [["US", 40, -100, 200]])
        self.assertIn(["10.0.0.2", "10.0.0.3", "Possible QUIC", 200], report["pairs"])
        self.assertIn(["@US", "10.0.0.2", "Possible QUIC", 200], report["pairs"])

    def setUp(self):
        from nf_test.intelligence import analyze

        self.analyze = analyze
        self.n = dict(
            id="cam",
            role="client",
            name="Yard",
            asset=8,
            status="Online",
            medium="Wi-Fi",
            radio=[1, None, -54],
            ip="10.0.0.2",
            parent="roof",
        )
        self.m = dict(
            operations={},
            intel={"days": {"d": {"up": 99, "down": 1}}},
            exports={
                "pairs": [["10.0.0.2", "@External", "DNS", 200]],
                "state": "Receiving",
            },
        )
        self.mem = {}

    def observe(self, t, cfg=None, checks=None):
        self.analyze([self.n], self.m, cfg or {}, self.mem, t, True, checks or [])
        return self.m["analysis"]

    def test_iot(self):
        for i in range(12):
            self.assertFalse(self.observe(i * 300)["alerts"])
        self.m["exports"]["pairs"] = [["10.0.0.2", "@External", "Web", 6000000]]
        self.assertEqual(len(self.observe(3600)["alerts"]), 2)
        self.m["exports"]["partial"] = True
        self.assertFalse(self.observe(3601)["alerts"])

    def test_roam(self):
        self.observe(2000)
        self.n["parent"] = "hall"
        self.observe(2050)
        self.n.update(parent="roof", inferred=True)
        self.observe(2100)
        self.assertEqual(self.n["roams"], [[2050, "roof", "hall", -54]])

    def test_checks_and_capacity(self):
        self.m["upload"] = [9, "Mbps"]
        report = self.observe(1000, {"intel": {"upload": 10}}, [["a", None], ["b", 4]])
        self.assertEqual(report["sla"][0][1], 99)
        self.assertEqual(report["reach"], "Partial")
        self.assertEqual(report["saturation"], [["upload", 90, [["cam", 200]]]])

    def test_manual_model(self):
        self.n.update(hostname="laptop", confidence="Manual", kind="Camera")
        self.observe(1000)
        self.assertEqual(self.n["asset"], 8)
        self.assertTrue(self.n["fingerprint"])

    def test_no_roam_across_disconnect(self):
        self.observe(2000)
        self.n["status"] = "Offline"
        self.observe(2015)
        self.n.update(status="Online", parent="lounge")
        self.observe(2030)
        self.assertFalse(self.n["roams"])

    def test_watchdog(self):
        from nf_test.intelligence import watchdog
        import asyncio
        from unittest.mock import patch, Mock

        async def connect(ip, port):
            self.assertEqual(port, 443)
            if ip == "1.1.1.1":
                raise OSError()
            return None, Mock()

        with patch("asyncio.open_connection", connect):
            rows = asyncio.run(watchdog())
        self.assertEqual(len(rows), 3)
        self.assertEqual(sum(t is None for _, t in rows), 1)

    def test_shared_lldp(self):
        from nf_test.intelligence import topology

        mac = "00:15:5D:00:00:33"
        self.n.update(mac=mac, parent="")
        tables = {
            "neighbors": [
                {"interface": "ether1", "mac-address": v, "discovered-by": "lldp"}
                for v in [mac, "00:15:5D:00:00:44"]
            ],
            "ports": [{"name": "ether1", "type": "ether"}],
        }
        topology([{}, self.n], tables, {}, {})
        self.assertNotIn("neighbor_port", self.n)

    def test_geo(self):
        from nf_test.intelligence import locate
        from unittest.mock import MagicMock, patch

        db = MagicMock()
        reader = db.open_database.return_value.__enter__.return_value
        reader.get.return_value = {
            "country": {"iso_code": "ZA"},
            "location": {"latitude": -28.772, "longitude": 31.9},
        }
        with patch.dict(
            sys.modules,
            {
                "maxminddb": db,
                "maxminddb.errors": types.SimpleNamespace(
                    InvalidDatabaseError=ValueError
                ),
            },
        ):
            self.assertEqual(
                locate(Path(__file__), {"8.8.8.8"})[0]["8.8.8.8"], ("ZA", -28.8, 31.9)
            )

    def test_plan_measurements(self):
        opts = {"intel": {"download": 100, "speed_entity": "sensor.speed_download"}}
        row = {
            "entry": "s",
            "source": "speedtestdotnet",
            "id": "sensor.speed_download",
            "a": {"unit_of_measurement": "Mbps"},
            "reported": 1000,
            "state": "82",
        }
        for _ in range(2):
            self.analyze([self.n], self.m, opts, self.mem, 1050, True, [], [row])
        self.assertEqual(
            self.m["analysis"]["sla"][-1], ["Download", 82, 100, "Mbps", 1]
        )


class TestFocusChecks(unittest.IsolatedAsyncioTestCase):
    async def test_only_current_unique_private_device(self):
        from nf_test.probes import FocusChecks
        from unittest.mock import patch, AsyncMock

        checks = FocusChecks()
        rows = [
            dict(id="a", ip="192.168.8.3"),
            dict(id="b", ip="192.168.8.3"),
            dict(id="c", ip="8.8.8.8"),
        ]
        with patch(
            "nf_test.probes.measure",
            AsyncMock(return_value={"latency": None, "loss": 100}),
        ) as ping:
            checks.refresh(rows)
            for row in rows:
                self.assertIn("error", await checks.once(row["id"], row["ip"]))
            checks.refresh(rows[:1])
            self.assertIn("error", await checks.once("a", "192.168.8.4"))
            self.assertEqual((await checks.once("a", "192.168.8.3"))["loss"], 100)
            self.assertTrue((await checks.once("a", "192.168.8.3"))["busy"])
            checks.updated -= 30
            self.assertIn("error", await checks.once("a", "192.168.8.3"))
            ping.assert_awaited_once_with("192.168.8.3", 1)


class TestMetadata(unittest.TestCase):
    def setUp(self):
        from nf_test import enrich

        self.engine = enrich.Sources()
        self.mac = "001122334455"
        self.ip = "192.168.8.7"
        self.node = dict(
            name="Unknown", id="known", mac=self.mac, ip=self.ip, status="Online"
        )
        self.engine.ssdp[self.ip, "test"] = (
            900,
            {
                "manufacturer": "Test",
                "friendlyname": "Office",
                "modelname": "MacBook Pro",
            },
        )

    def test_matching(self):
        from nf_test import intelligence

        self.engine.ble["radio"] = {"Bluetooth": "BLE name"}
        self.engine.dhcp[self.mac] = (self.ip, "notebook")
        totals = self.engine.apply(
            [self.node],
            {self.mac: {"dhcp_vendor": "MSFT 5.0"}},
            {self.mac: {"bluetooth": ["radio"]}},
            {"devices": {"known": {"name": "Custom"}}},
            {},
            1000,
            True,
        )
        self.assertEqual(totals, {"Registry": 1, "Bluetooth": 1, "DHCP": 1, "SSDP": 1})
        self.assertEqual(self.node["observations"]["OS hint"], "Windows family")
        self.assertEqual(self.node["name"], "Unknown")
        intelligence.specialize(self.node)
        self.assertEqual(self.node["asset"], 32)
        self.node.update(asset=3, confidence="Manual")
        intelligence.specialize(self.node)
        self.assertEqual(self.node["asset"], 3)

    def test_private_or_reused(self):
        from nf_test import enrich

        self.engine.ptr[self.ip] = (900, "old", "other-person")
        self.engine.snmp[self.ip] = {"System name": "Switch"}
        self.engine.apply(
            [self.node, dict(self.node, id="duplicate", mac=None)],
            {},
            {},
            {"intel": {"reverse_dns": True}},
            {},
            1000,
            True,
        )
        self.assertEqual(self.node["observations"], {})
        self.engine.apply(
            [self.node], {}, {}, {"intel": {"reverse_dns": True}}, {}, 3000, True
        )
        self.assertEqual(self.node["observations"], {"SNMP System name": "Switch"})
        private = dict(self.node, mac="021122334455", vendor="A")
        book = {private["mac"]: {}}
        enrich.retain([private], book, 3000)
        self.assertEqual(book[private["mac"]], {})

    def test_expiry(self):
        from nf_test import enrich

        book = {self.mac: {}}
        self.engine.apply([self.node], {}, {}, {}, book, 1000, True)
        enrich.retain([self.node], book, 1000)
        fresh = dict(self.node, model=None, vendor=None)
        self.engine.apply([fresh], {}, {}, {}, book, 5000, False)
        self.assertEqual(fresh["observations"]["Remembered model"], "MacBook Pro")
        fresh.update(model=None, vendor=None)
        self.engine.apply([fresh], {}, {}, {}, book, 3000000, False)
        self.assertFalse(fresh.get("model"))

    def test_targets(self):
        from nf_test import enrich

        self.assertEqual(enrich.targets(self.ip + ", " + self.ip), [self.ip])
        for v in [
            "8.8.8.8",
            "192.168.8.0/24",
            "localhost",
            "127.0.0.1",
            ",".join("10.0.0." + str(x) for x in range(1, 10)),
        ]:
            with self.assertRaises(ValueError):
                enrich.targets(v)

    def test_ports(self):
        health = Health()
        m = {}
        port = {
            "name": "ether1",
            "running": "true",
            "rate": "1Gbps",
            "poe-out-status": "powered-on",
        }
        for n, count in enumerate([1, 2, 0, 0]):
            health.assess(
                [],
                m,
                {},
                [],
                {"ports": [dict(port, **{"rx-error": count})]},
                1000 + n,
                True,
            )
        self.assertEqual(m["ports"]["ether1"]["PoE"], "powered-on")
        self.assertEqual(m["ports"]["ether1"]["history"], [(1001, "1 new errors")])
