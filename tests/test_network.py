"""Run with python -m unittest discover -s tests."""

from pathlib import Path
import sys, unittest

sys.path.insert(
    0, str(Path(__file__).resolve().parents[1] / "custom_components/nexus_flow")
)
from network import build, metric, url_ok


def row(name, mac, **extra):
    return dict(
        id="device_tracker." + name,
        source="tplink_deco",
        name=name,
        state="home",
        last=0,
        a=dict(mac=mac, **extra),
    )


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
