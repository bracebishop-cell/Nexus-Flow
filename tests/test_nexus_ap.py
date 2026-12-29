"""Standalone AP parsing and end-to-end topology fixtures. No LAN access."""

import importlib.util
import unittest
from pathlib import Path
from types import SimpleNamespace as Box

spec = importlib.util.spec_from_file_location(
    "reader", Path(__file__).resolve().parents[1] / "standalone/nexus_ap/reader.py"
)
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)
from nf_test.huawei import append_access_points
from test_network import build


class TestAccessPoint(unittest.TestCase):
    def setUp(self):
        self.ap = "00:11:22:33:44:55"
        self.mac = "10:11:22:33:44:55"
        self.rows = []
        self.data = reader.parse(
            dict(
                device={"DeviceName": "IC5980", "MacAddress1": self.ap},
                status={"CurrentWifiUser": "0"},
                lan={
                    "Hosts": {
                        "Host": [
                            dict(
                                MacAddress=self.mac, InterfaceType="Ethernet", Active=1
                            )
                        ]
                    }
                },
                wlan={
                    "Hosts": {
                        "Host": dict(
                            MacAddress=self.mac,
                            HostName="Camera",
                            IpAddress="192.168.10.51",
                        )
                    }
                },
            )
        )
        self.now = int(self.data["last_updated"].timestamp())
        self.entry = Box(
            entry_id="native",
            data={"host": "http://192.168.10.50", "map_id": "old"},
            title="Outdoor",
            runtime_data=Box(data=self.data, last_update_success=True),
        )

    def test_without_playfaster(self):
        append_access_points(self.rows, [], self.now, [self.entry])
        nodes, _ = build(self.rows, {}, now=self.now)
        self.assertEqual(len(nodes), 3)
        ap, cam = nodes[1:]
        self.assertEqual(ap["role"], "ap")
        self.assertEqual(ap["huawei"]["coverage"], "Count mismatch")
        self.assertEqual(cam["parent"], "huawei_ap.old")
        self.assertEqual(cam["link"], "Wi-Fi")

    def test_bridge_only(self):
        self.data.update(stations=[], tables=["lan"])
        append_access_points(self.rows, [], self.now, [self.entry])
        self.rows.append(
            dict(
                id="device_tracker.camera",
                source="mikrotik_extended",
                uid="",
                last=self.now,
                state="home",
                name="camera",
                a={"mac": self.mac},
            )
        )
        hosts = {
            m.replace(":", ""): dict(
                bridge_port="ether2", bridge="bridge", vlan="1", observed=self.now
            )
            for m in (self.mac, self.ap)
        }

        def graph(config):
            return build(
                self.rows,
                {"devices": config},
                hosts,
                self.now,
                {"ports": [{"name": "ether2"}]},
            )[0]

        nodes = graph({})
        self.assertNotEqual(nodes[-1]["parent"], nodes[1]["id"])
        self.assertEqual(nodes[1]["huawei"]["shared"], ["camera"])
        cfg = {"huawei_ap.old": {"parent": "gateway", "health_port": "ether2"}}
        nodes = graph(cfg)
        self.assertEqual(nodes[-1]["parent"], "huawei_ap.old")
        self.assertIn("unconfirmed", nodes[-1]["inferred"])
        cfg["device_tracker.camera"] = {"parent": "gateway"}
        self.assertEqual(graph(cfg)[-1]["parent"], "gateway")

    def test_stale(self):
        append_access_points(self.rows, [], self.now + 310, [self.entry])
        self.assertEqual(len(self.rows), 1)
        self.assertFalse(self.rows[0]["huawei"]["fresh"])

    def test_no_phantom_clients(self):
        lan = [
            {
                "MacAddress": "10:11:22:33:44:%02x" % i,
                "Active": "1",
                "InterfaceType": "Ethernet",
            }
            for i in range(14)
        ]
        result = reader.parse(
            dict(lan={"Hosts": {"Host": lan}}, status={"CurrentWifiUser": "0"})
        )
        self.assertIsNone(result["station_count"])
        self.assertEqual(result["total_connected"], 14)
        self.assertEqual(result["stations"], [])

    def test_address(self):
        self.assertEqual(reader.endpoint("192.168.10.50"), "http://192.168.10.50")
        for addr in (
            "http://user:pw@192.168.10.50",
            "https://example.org",
            "127.0.0.1",
            "10.0.0.2/url",
            "10.0.0.2?key=secret",
        ):
            with self.assertRaises(ValueError):
                reader.endpoint(addr)
