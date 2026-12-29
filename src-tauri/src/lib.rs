mod commands;
mod database;
mod models;
mod repositories;
mod services;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let database_path = app.path().app_data_dir()?.join("medina-pos.sqlite3");
            services::backups::apply_pending_restore(&database_path)
                .map_err(std::io::Error::other)?;
            let pool = tauri::async_runtime::block_on(database::initialize(&database_path))
                .map_err(std::io::Error::other)?;
            app.manage(pool);
            app.manage(models::auth::AuthSessionStore::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::auth::login,
            commands::auth::logout,
            commands::backups::list_backups,
            commands::backups::create_backup,
            commands::backups::restore_backup,
            commands::cash::list_cash_registers,
            commands::cash::get_current_cash_session,
            commands::cash::list_cash_sessions,
            commands::cash::open_cash_session,
            commands::cash::close_cash_session,
            commands::cash::create_cash_movement,
            commands::customers::list_customers,
            commands::customers::search_pos_customers,
            commands::customers::create_customer,
            commands::customers::update_customer,
            commands::customers::deactivate_customer,
            commands::customers::list_customer_sales,
            commands::dashboard::get_dashboard_summary,
            commands::inventory::list_inventory_movements,
            commands::inventory::adjust_inventory,
            commands::suppliers::list_suppliers,
            commands::suppliers::create_supplier,
            commands::suppliers::update_supplier,
            commands::suppliers::deactivate_supplier,
            commands::sales::create_sale,
            commands::sales::list_sales,
            commands::sales::get_sale,
            commands::sales::reverse_sale,
            commands::sales::return_sale,
            commands::products::list_products,
            commands::products::list_product_categories,
            commands::products::list_product_brands,
            commands::products::get_product_settings,
            commands::products::create_product,
            commands::products::update_product,
            commands::products::deactivate_product,
            commands::products::create_product_category,
            commands::products::create_product_brand,
            commands::purchases::list_purchases,
            commands::purchases::get_purchase,
            commands::purchases::receive_purchase,
            commands::reports::get_sales_report,
            commands::settings::get_business_settings,
            commands::settings::update_business_settings,
            commands::users::list_users,
            commands::users::create_user,
            commands::users::update_user,
            commands::setup::is_setup_complete,
            commands::setup::complete_initial_setup
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
