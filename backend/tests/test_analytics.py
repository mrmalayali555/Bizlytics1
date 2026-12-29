import unittest
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from analytics import (
    calculate_days_of_cover,
    calculate_reorder_point,
    calculate_suggested_po_qty,
    compute_business_health,
    load_mock_json,
    simulate_what_if_scenario,
    validate_and_parse_csv,
)


class AnalyticsCalculationTests(unittest.TestCase):
    def test_inventory_formulas(self):
        # Reorder Point = avg_daily_demand * lead_time + safety_stock
        self.assertEqual(calculate_reorder_point(20, 3, 40), 100)
        self.assertEqual(calculate_days_of_cover(60, 15), 4.0)
        self.assertEqual(calculate_suggested_po_qty(20, 3, 40, 80, 0), 160)
        # Stock in transit pushes net above ROP -> 0 PO
        self.assertEqual(calculate_suggested_po_qty(20, 3, 40, 80, 50), 0)

    def test_what_if_separates_fixed_and_variable_costs(self):
        res = simulate_what_if_scenario(
            base_sales_inr=4694834,
            base_cogs_inr=3639560,
            fixed_monthly_cost_inr=245000,
            price_change_pct=5.0,
            supplier_cost_change_pct=0.0,
            demand_change_pct=0.0,
        )
        self.assertTrue(res["is_illustrative_estimate"])
        self.assertGreater(res["scenario_net_operating_profit_inr"], res["base_net_operating_profit_inr"])

    def test_csv_preserves_malformed_rows(self):
        sample = (
            "bill_id,sale_datetime,product_id,product_name,qty,unit_selling_price_inr,custom_note\n"
            "B1,2026-12-28,PRD-1,Matta Rice,2,335,vip\n"
            "B1,2026-12-28,PRD-1,Matta Rice,-1,335,dup_negative\n"
            "B2,2026-12-28,,Milk,,28,missing_qty\n"
        )
        upload, quality = validate_and_parse_csv(sample, "test.csv")
        self.assertEqual(upload["row_count"], 3)
        self.assertEqual(quality["preserved_records_count"], 3)
        self.assertGreater(quality["checks"][0]["affected_rows"], 0)
        self.assertGreater(quality["checks"][1]["affected_rows"], 0)
        self.assertEqual(upload["unsupported_fields"][0]["column_name"], "custom_note")

    def test_business_health_from_mock_json(self):
        health = compute_business_health(
            load_mock_json("overview-summary.json"),
            load_mock_json("inventory-overview.json"),
            load_mock_json("profit-intelligence.json"),
        )
        self.assertGreater(health["overall_score"], 0)
        self.assertIn(health["status"], ("Healthy", "Needs Attention", "At Risk"))


if __name__ == "__main__":
    unittest.main()
