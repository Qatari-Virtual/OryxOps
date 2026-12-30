"""Period resolution tests for the staff statistics API (TASK-8.4, part of #190).

Covers the week and month edges required by issue #190's acceptance criteria.
"""

from __future__ import annotations

import unittest
from datetime import date

from app.services.statistics import (
    DEFAULT_PERIOD,
    PERIOD_LABELS,
    resolve_period,
)


class ResolvePeriodTests(unittest.TestCase):
    def test_default_period_is_last_30_days(self):
        self.assertEqual(DEFAULT_PERIOD, "last_30_days")
        self.assertIn(DEFAULT_PERIOD, PERIOD_LABELS)

    def test_this_week_starts_monday_midweek(self):
        # 2026-12-30 is a Wednesday; the UTC week starts Monday 2026-12-28.
        rp = resolve_period("this_week", date(2026, 12, 30))
        self.assertEqual(rp.start, date(2026, 12, 28))
        self.assertEqual(rp.end, date(2026, 12, 30))
        self.assertEqual(rp.length_days, 3)
        # Equal-length window immediately before: the same weekdays last week.
        self.assertEqual(rp.prev_start, date(2026, 12, 25))
        self.assertEqual(rp.prev_end, date(2026, 12, 27))

    def test_this_week_on_monday_is_one_day(self):
        # Today is Monday: the period is a single day, and the equal-length
        # rule makes the previous period the single day before it (Sunday).
        rp = resolve_period("this_week", date(2026, 12, 28))
        self.assertEqual(rp.start, date(2026, 12, 28))
        self.assertEqual(rp.end, date(2026, 12, 28))
        self.assertEqual(rp.prev_start, date(2026, 12, 27))
        self.assertEqual(rp.prev_end, date(2026, 12, 27))

    def test_this_week_on_sunday_covers_the_whole_week(self):
        # 2026-12-27 is a Sunday (the last day of the Monday-start week).
        rp = resolve_period("this_week", date(2026, 12, 27))
        self.assertEqual(rp.start, date(2026, 12, 21))
        self.assertEqual(rp.end, date(2026, 12, 27))
        self.assertEqual(rp.length_days, 7)
        self.assertEqual(rp.prev_start, date(2026, 12, 14))
        self.assertEqual(rp.prev_end, date(2026, 12, 20))

    def test_this_month_starts_on_the_first(self):
        rp = resolve_period("this_month", date(2026, 12, 31))
        self.assertEqual(rp.start, date(2026, 12, 1))
        self.assertEqual(rp.end, date(2026, 12, 31))
        self.assertEqual(rp.length_days, 31)
        # Equal length immediately before: the 31 days ending on Nov 30.
        self.assertEqual(rp.prev_start, date(2026, 10, 31))
        self.assertEqual(rp.prev_end, date(2026, 11, 30))

    def test_this_month_on_the_first_is_one_day(self):
        rp = resolve_period("this_month", date(2026, 1, 1))
        self.assertEqual(rp.start, date(2026, 1, 1))
        self.assertEqual(rp.end, date(2026, 1, 1))
        self.assertEqual(rp.prev_start, date(2025, 12, 31))
        self.assertEqual(rp.prev_end, date(2025, 12, 31))

    def test_rolling_windows_end_today(self):
        for label, days in (
            ("last_7_days", 7),
            ("last_30_days", 30),
            ("last_90_days", 90),
        ):
            with self.subTest(label=label):
                today = date(2026, 12, 30)
                rp = resolve_period(label, today)
                self.assertEqual(rp.end, today)
                self.assertEqual(rp.length_days, days)
                self.assertEqual(rp.start, date(2026, 12, 30) - (days - 1) * rp_delta())
                self.assertEqual(rp.prev_end, date(2026, 12, 30) - days * rp_delta())
                self.assertEqual(rp.length_days, (rp.end - rp.start).days + 1)

    def test_year_starts_january_first(self):
        rp = resolve_period("year", date(2026, 12, 30))
        self.assertEqual(rp.start, date(2026, 1, 1))
        self.assertEqual(rp.end, date(2026, 12, 30))
        # 365 days in 2026 so far (Jan 1 .. Dec 30); previous window is the
        # equal-length window immediately before, shifted into 2025.
        self.assertEqual(rp.length_days, 364)
        self.assertEqual(rp.prev_end, date(2025, 12, 31))
        self.assertEqual(rp.prev_start, date(2025, 1, 2))

    def test_year_on_new_years_day_is_one_day(self):
        rp = resolve_period("year", date(2026, 1, 1))
        self.assertEqual(rp.start, date(2026, 1, 1))
        self.assertEqual(rp.end, date(2026, 1, 1))
        self.assertEqual(rp.prev_start, date(2025, 12, 31))
        self.assertEqual(rp.prev_end, date(2025, 12, 31))

    def test_custom_range_uses_given_dates(self):
        rp = resolve_period(
            "custom",
            date(2026, 12, 30),
            date_from=date(2026, 12, 1),
            date_to=date(2026, 12, 31),
        )
        self.assertEqual(rp.start, date(2026, 12, 1))
        self.assertEqual(rp.end, date(2026, 12, 31))
        self.assertEqual(rp.length_days, 31)
        self.assertEqual(rp.prev_start, date(2026, 10, 31))
        self.assertEqual(rp.prev_end, date(2026, 11, 30))

    def test_custom_range_single_day(self):
        rp = resolve_period(
            "custom",
            date(2026, 12, 30),
            date_from=date(2026, 5, 10),
            date_to=date(2026, 5, 10),
        )
        self.assertEqual(rp.length_days, 1)
        self.assertEqual(rp.prev_start, date(2026, 5, 9))
        self.assertEqual(rp.prev_end, date(2026, 5, 9))

    def test_custom_range_requires_dates(self):
        with self.assertRaises(ValueError):
            resolve_period("custom", date(2026, 12, 30))

    def test_custom_range_rejects_reversed_range(self):
        with self.assertRaises(ValueError):
            resolve_period(
                "custom",
                date(2026, 12, 30),
                date_from=date(2026, 12, 31),
                date_to=date(2026, 12, 1),
            )

    def test_custom_range_rejects_dates_before_the_first_year(self):
        # Year 1 used to overflow the previous-period arithmetic (a 500).
        with self.assertRaises(ValueError):
            resolve_period(
                "custom",
                date(2026, 12, 30),
                date_from=date(1, 1, 1),
                date_to=date(1, 12, 31),
            )
        with self.assertRaises(ValueError):
            resolve_period(
                "custom",
                date(2026, 12, 30),
                date_from=date(1000, 1, 1),
                date_to=date(1000, 12, 31),
            )

    def test_custom_range_rejects_ranges_over_two_years(self):
        with self.assertRaises(ValueError):
            resolve_period(
                "custom",
                date(2026, 12, 30),
                date_from=date(2024, 1, 1),
                date_to=date(2026, 12, 31),
            )

    def test_custom_range_allows_two_leap_years(self):
        # 731 days is the leap-inclusive two-year cap and stays allowed.
        rp = resolve_period(
            "custom",
            date(2026, 12, 30),
            date_from=date(2024, 1, 1),
            date_to=date(2025, 12, 31),
        )
        self.assertEqual(rp.length_days, 731)
        self.assertEqual(rp.prev_start, date(2021, 12, 31))
        self.assertEqual(rp.prev_end, date(2023, 12, 31))

    def test_unknown_period_label_rejected(self):
        with self.assertRaises(ValueError):
            resolve_period("last_year", date(2026, 12, 30))

    def test_label_echoed(self):
        rp = resolve_period("this_week", date(2026, 12, 30))
        self.assertEqual(rp.label, "this_week")


def rp_delta():
    from datetime import timedelta

    return timedelta(days=1)


if __name__ == "__main__":
    unittest.main()
