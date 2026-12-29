"""Check the overview without a browser or real network requests."""

import asyncio
import unittest
from unittest.mock import patch

from test_network import metric
from nf_test.probes import Probes


def device(i, **changes):
    return dict(
        dict(
            id=str(i), role="client", status="Online", ip=f"192.168.10.{i}", parent="ap"
        ),
        **changes,
    )


class Background(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.probes = Probes()
        self.nodes = [device(1)]
        self.opts = {}

    def capture(self, enabled=True):
        for n in self.nodes:
            n["health"] = dict(grade="Unknown", issues=[], data=[])
        self.probes.attach(self.nodes, self.opts, [], 1000, metric, enabled)
        return self.nodes[0]["health"]["grade"]

    async def test_updates_without_focus_then_moves(self):
        self.assertEqual(self.capture(), "Unknown")
        with (
            patch("nf_test.probes.time", return_value=1000),
            patch(
                "nf_test.probes.measure", return_value=dict(loss=0, latency=7)
            ) as ping,
        ):
            await self.probes.run_auto()
            await self.probes.run_auto()
            ping.assert_awaited_once_with("192.168.10.1", 3)
            self.assertEqual(self.capture(), "OK")
            self.nodes[0]["parent"] = "new"
            self.assertEqual(self.capture(), "Unknown")
            ping.return_value = dict(loss=100, latency=None)
            await self.probes.run_auto()
            self.assertEqual(self.capture(), "Warning")
            self.assertIn("No ICMP replies", self.nodes[0]["health"]["issues"])
            self.assertEqual(self.capture(False), "Unknown")
            await self.probes.run_auto()
            self.assertEqual(ping.await_count, 2)

    async def test_eligibility(self):
        self.nodes = [
            device(1),
            device(2, ip="192.168.10.1"),
            device(3, status="Offline"),
            device(4, ip="8.8.8.8"),
            device(5, address_conflict=True),
            device(6, role="switch", status="Unknown"),
            device(7),
            device(8),
            device(9, ip=""),
        ]
        self.opts = {
            "7": dict(ping=True),
            "8": dict(latency_sensor="a", loss_sensor="b"),
        }
        self.capture()
        self.assertEqual(set(self.probes.targets), {"6"})

    async def test_rotation_and_stale_reply(self):
        self.nodes = [device(i) for i in range(1, 26)]
        self.capture()

        async def fake(ip, count):
            await asyncio.sleep(0)
            if ip.endswith(".1"):
                self.nodes[0]["ip"] = "192.168.10.88"
                self.capture()
            return dict(loss=0, latency=12)

        with patch("nf_test.probes.measure", side_effect=fake) as ping:
            await asyncio.gather(self.probes.run_auto(), self.probes.run_auto())
            self.assertEqual(ping.await_count, 12)
            self.assertNotIn("1", self.probes.recent)
            await self.probes.run_auto()
            await self.probes.run_auto()
            self.assertEqual(len(self.probes.recent), 25)
