# Bizlytics — 3-Minute Hackathon Demo Script (Kerala Supermarket)

**Store:** *Malabar Fresh Mart*, Edappally, Kochi (Synthetic Demonstration Dataset — 96 products, 8 grocery categories, 90 days of POS bills).

### 0:00 – 0:30 · Login, DPDP Consent & CSV/Demo Data Upload
1. Open `http://localhost:5173` (`/login`), switch or preview Malayalam (`മലയാളം`) / English (`en`), review DPDP notice, and sign in.
2. On `/upload`, show CSV/Excel column mapping, unsupported-field disclosure (`pos_terminal_note`), and **91/100 Data Quality Report** (synthetic dataset clearly labeled).

### 0:30 – 1:10 · Business Overview & Interactive Graphs
1. On `/overview`, show Today's Sales, 30-Day Net Sales, Gross Profit (`Net Sales - COGS`), Gross Margin %, Bills, and Avg Bill Value.
2. Toggle **Daily vs Weekly Revenue & Gross Profit chart**, inspect **Top-Selling Categories bar chart**, and **Best-Performing Products**.

### 1:10 – 1:50 · Smart Inventory & Batch Expiry Alerts
1. Open `/inventory`: inspect Stock Valuation, Category Risk chart, and **Batch Expiry Timeline** (`Already Expired`, `0–3d`, `4–7d`, `8–14d`).
2. Highlight calculated **Days of Cover**, **Reorder Point**, and **Suggested Purchase Qty** for `Palakkad Matta Rice`, `Milma Rich Milk`, and `Kera Coconut Oil`.

### 1:50 – 2:30 · Demand Forecast & Profit Intelligence
1. On `/forecast`: toggle **7-Day / 30-Day Forecast**, show solid **Actual vs dashed Predicted + Confidence Band**, **Day-of-Week Pattern**, and **Product-Level Drill-Down** alongside **Model Accuracy & Limitations**.
2. On `/profit`: review **Category Profit vs COGS chart**, discount/return erosion, and declining-margin SKUs.

### 2:30 – 3:00 · Customer Basket Insights & AI Business Advisor
1. Glance at `/customers` for **RFM Segments** and **Market-Basket Pairs** (*Whole Wheat Bread + Milma Rich Milk — 68% confidence, 2.4x lift*).
2. On `/advisor`: ask *"What should I reorder tomorrow?"* or *"Which products are approaching expiry?"* (text or voice, English or Malayalam), view the **5-part grounded recommendation**, and click **Accept** to log the business decision.
