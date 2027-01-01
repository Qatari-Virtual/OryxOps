"""Unit tests for selective VIP Discord webhook embeds (V5)."""

import unittest
from types import SimpleNamespace

from app.services.vip_discord import build_vip_event_embed


class TestVipDiscordEmbed(unittest.TestCase):
    def test_amiri_convoy_embed_contains_both_flight_numbers_and_link(self):
        lead = SimpleNamespace(
            flight_number="Q45001",
            division="AMIRI",
            title="Geneva Summit (Lead)",
            briefing_text="Official state visit.",
            origin_icao="OTHH",
            route_json=[
                {"leg": 1, "origin": "OTHH", "dest": "LSGG", "nm": 2590},
                {"leg": 2, "origin": "LSGG", "dest": "OTHH", "nm": 2590},
            ],
            min_rank_name="Sapphire",
            deadline_days=7,
            multiplier=1.5,
            convoy_role="LEAD",
        )
        escort = SimpleNamespace(flight_number="Q45002")
        payload = build_vip_event_embed(
            [lead, escort], portal_base_url="https://example.test"
        )
        embed = payload["embeds"][0]
        self.assertIn("Q45001", str(embed["fields"]))
        self.assertIn("Q45002", str(embed["fields"]))
        self.assertIn("https://example.test/vip", embed["description"])
        self.assertIn("Twin-Ship Convoy", str(embed["fields"]))


if __name__ == "__main__":
    unittest.main()
