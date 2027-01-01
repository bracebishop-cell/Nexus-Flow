"""Check adapter routing and stale data without Home Assistant."""
from datetime import datetime, timezone
import importlib.util
from pathlib import Path
from types import SimpleNamespace as Box
import unittest

spec = importlib.util.spec_from_file_location("hive_feed", Path(__file__).resolve().parents[1] / "custom_components/nexus_flow/data_hive.py")
feed = importlib.util.module_from_spec(spec)
spec.loader.exec_module(feed)


class TestHiveFeed(unittest.TestCase):
    def setUp(self):
        self.ap = Box(entry_id="old", data={})
        self.mesh = Box(entry_id="mesh", data={"provider":"deco"})
        self.router = Box(entry_id="mt", data={"provider":"mikrotik", "host":"192.168.1.1"},
                          runtime_data=Box(last_update_success=True, data={
                              "polled_at":datetime.fromtimestamp(1000, timezone.utc),
                              "router_tables":{"ports":[]}}))

    def test_adapt(self):
        entries = [self.ap, self.mesh, self.router]
        rows = [dict(entry=e.entry_id, source="nexus_data_hive", uid="mt_system_cpu_load") for e in entries]
        self.assertEqual(feed.adapt(rows, entries), [self.ap])
        self.assertEqual([r["source"] for r in rows], ["nexus_data_hive", "tplink_deco", "mikrotik_extended"])
        self.assertEqual(rows[-1]["uid"], "system_cpu_load")

    def test_source(self):
        self.assertEqual(feed.router_feed([self.mesh,self.router], 1010)[0], {"ports":[]})
        self.assertIsNone(feed.router_feed([self.router,self.router], 1010))
        self.assertEqual(feed.router_feed([self.router], 1151)[0], {})
        self.assertIsNone(feed.router_feed([self.router], 1010, "192.168.1.2"))
        self.router.runtime_data.last_update_success = False
        self.assertEqual(feed.router_feed([self.router], 1010)[0], {})

    def test_status_redaction(self):
        self.router.title = "Gateway"
        self.router.data["password"] = "never expose"
        self.assertEqual(feed.source_status([self.router], 1015),
                         [{"title":"Gateway", "current":True, "age":15}])
        self.assertFalse(feed.source_status([self.router], 1151)[0]["current"])
