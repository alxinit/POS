use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SalesReport {
    pub range_days: i64,
    pub sales_total_cents: i64,
    pub transactions: i64,
    pub units_sold: f64,
    pub discounts_cents: i64,
    pub taxes_cents: i64,
    pub estimated_profit_cents: Option<i64>,
    pub sales_without_cost_snapshot: i64,
    pub daily_sales: Vec<DailySalesTotal>,
    pub payment_methods: Vec<PaymentMethodTotal>,
    pub top_products: Vec<ReportTopProduct>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DailySalesTotal {
    pub day: String,
    pub total_cents: i64,
    pub transactions: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaymentMethodTotal {
    pub method: String,
    pub amount_cents: i64,
    pub transactions: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportTopProduct {
    pub product_id: String,
    pub name: String,
    pub sku: String,
    pub quantity_sold: f64,
    pub revenue_cents: i64,
}
