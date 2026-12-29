use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardSummary {
    pub sales_today_cents: i64,
    pub sales_yesterday_cents: i64,
    pub transactions_today: i64,
    pub items_sold_today: f64,
    pub active_products: i64,
    pub active_customers: i64,
    pub low_stock_count: i64,
    pub low_stock_products: Vec<LowStockProduct>,
    pub recent_sales: Vec<RecentSale>,
    pub sales_by_day: Vec<DailySales>,
    pub top_products: Vec<TopProduct>,
    pub open_cash_sessions: i64,
    pub expected_cash_cents: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LowStockProduct {
    pub product_id: String,
    pub name: String,
    pub sku: String,
    pub quantity: f64,
    pub minimum_quantity: f64,
    pub unit: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentSale {
    pub id: String,
    pub receipt_number: String,
    pub customer_name: Option<String>,
    pub total_cents: i64,
    pub created_at: String,
    pub item_count: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DailySales {
    pub day: String,
    pub total_cents: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TopProduct {
    pub product_id: String,
    pub name: String,
    pub quantity_sold: f64,
}
