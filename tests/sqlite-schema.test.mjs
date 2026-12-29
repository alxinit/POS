import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const migration = [
  "0001_initial_schema.sql",
  "0002_business_setup.sql",
  "0003_cash_operations.sql",
  "0004_transactional_sales.sql",
  "0005_customer_read_permission.sql",
  "0006_idempotent_inventory_adjustments.sql",
  "0007_idempotent_purchases.sql",
  "0008_sale_cost_snapshots.sql",
  "0009_login_attempt_limits.sql",
  "0010_receipt_logo_data_uri.sql",
  "0011_sale_reversals.sql",
  "0012_sale_tax_treatment.sql",
  "0013_partial_sale_returns.sql",
]
  .map((fileName) =>
    readFileSync(new URL(`../src-tauri/migrations/${fileName}`, import.meta.url), "utf8"),
  )
  .join("\n");

function createDatabase() {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON");
  database.exec(migration);
  return database;
}

function rustQueryLiterals(relativePath) {
  const source = readFileSync(new URL(`../src-tauri/src/${relativePath}`, import.meta.url), "utf8");
  const queries = [];
  let searchFrom = 0;
  while (true) {
    const callStart = source.indexOf("sqlx::query(", searchFrom);
    if (callStart < 0) break;
    const quoteStart = source.indexOf('"', callStart);
    if (quoteStart < 0) break;
    let quoteEnd = quoteStart + 1;
    while (quoteEnd < source.length) {
      if (source[quoteEnd] === '"' && source[quoteEnd - 1] !== "\\") break;
      quoteEnd += 1;
    }
    if (quoteEnd >= source.length) break;
    queries.push(
      source
        .slice(quoteStart + 1, quoteEnd)
        .replace(/\\\r?\n[ \t]*/g, ""),
    );
    searchFrom = quoteEnd + 1;
  }
  return queries;
}

test("SQLite VACUUM INTO creates a standalone integrity-checked backup", () => {
  const directory = mkdtempSync(join(tmpdir(), "medina-pos-backup-"));
  const database = createDatabase();
  const backupPath = join(directory, "backup-test.sqlite3");
  try {
    database
      .prepare("INSERT INTO products (id, sku, name, price_cents) VALUES (?, ?, ?, ?)")
      .run("product", "SKU-1", "Snapshot product", 1250);
    database.prepare("VACUUM INTO ?").run(backupPath);

    const backup = new DatabaseSync(backupPath, { readOnly: true });
    try {
      assert.equal(backup.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
      assert.equal(
        backup.prepare("SELECT name FROM products WHERE id = ?").get("product").name,
        "Snapshot product",
      );
    } finally {
      backup.close();
    }
  } finally {
    database.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("login attempts lock a username after five failures and expire safely", () => {
  const database = createDatabase();
  try {
    const recordFailure = database.prepare(
      "INSERT INTO login_attempts (username_key, failed_attempts, window_started_at, locked_until) VALUES (?, 1, ?, NULL) ON CONFLICT(username_key) DO UPDATE SET failed_attempts = CASE WHEN login_attempts.window_started_at <= excluded.window_started_at - ? OR (login_attempts.locked_until IS NOT NULL AND login_attempts.locked_until <= excluded.window_started_at) THEN 1 ELSE MIN(login_attempts.failed_attempts + 1, ?) END, window_started_at = CASE WHEN login_attempts.window_started_at <= excluded.window_started_at - ? OR (login_attempts.locked_until IS NOT NULL AND login_attempts.locked_until <= excluded.window_started_at) THEN excluded.window_started_at ELSE login_attempts.window_started_at END, locked_until = CASE WHEN CASE WHEN login_attempts.window_started_at <= excluded.window_started_at - ? OR (login_attempts.locked_until IS NOT NULL AND login_attempts.locked_until <= excluded.window_started_at) THEN 1 ELSE login_attempts.failed_attempts + 1 END >= ? THEN excluded.window_started_at + ? ELSE NULL END",
    );
    for (let attempt = 0; attempt < 5; attempt += 1) {
      recordFailure.run("cashier", 1000 + attempt, 900, 5, 900, 900, 5, 900);
    }

    const locked = database
      .prepare("SELECT failed_attempts, locked_until FROM login_attempts WHERE username_key = ?")
      .get("CASHIER");
    assert.equal(locked.failed_attempts, 5);
    assert.equal(locked.locked_until, 1904);

    database
      .prepare("DELETE FROM login_attempts WHERE (locked_until IS NOT NULL AND locked_until <= ?) OR (locked_until IS NULL AND window_started_at <= ? - ?)")
      .run(1903, 1903, 900);
    assert.equal(database.prepare("SELECT count(*) AS count FROM login_attempts").get().count, 1);
    database
      .prepare("DELETE FROM login_attempts WHERE (locked_until IS NOT NULL AND locked_until <= ?) OR (locked_until IS NULL AND window_started_at <= ? - ?)")
      .run(1904, 1904, 900);
    assert.equal(database.prepare("SELECT count(*) AS count FROM login_attempts").get().count, 0);
  } finally {
    database.close();
  }
});

test("initial migration creates the expected business tables", () => {
  const database = createDatabase();
  try {
    const tableCount = database
      .prepare(
        "SELECT count(*) AS count FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
      )
      .get().count;

    assert.equal(tableCount, 34);
    assert.equal(database.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
    assert.equal(
      database.prepare("SELECT count(*) AS count FROM roles").get().count,
      2,
    );
    assert.equal(
      database
        .prepare("SELECT count(*) AS count FROM cash_registers WHERE id = 'register-main'")
        .get().count,
      1,
    );
  } finally {
    database.close();
  }
});

test("migration 0013 preserves historical full reversals as fully returned sales", () => {
  const database = new DatabaseSync(":memory:");
  database.exec("PRAGMA foreign_keys = ON");
  const partialReturnsMigration = readFileSync(
    new URL("../src-tauri/migrations/0013_partial_sale_returns.sql", import.meta.url),
    "utf8",
  );
  const previousMigrations = migration.replace(partialReturnsMigration, "");
  try {
    database.exec(previousMigrations);
    database
      .prepare("INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)")
      .run("admin", "role-admin", "admin", "hash", "Admin");
    database
      .prepare("INSERT INTO products (id, sku, name, price_cents) VALUES (?, ?, ?, ?)")
      .run("product", "SKU-OLD-RETURN", "Legacy", 500);
    database
      .prepare("INSERT INTO sales (id, idempotency_key, user_id, subtotal_cents, total_cents, status) VALUES (?, ?, ?, ?, ?, 'refunded')")
      .run("legacy-sale", "legacy-sale-key", "admin", 500, 500);
    database
      .prepare("INSERT INTO sale_items (id, sale_id, product_id, product_name, sku, quantity, unit_price_cents, line_total_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run("legacy-line", "legacy-sale", "product", "Legacy", "SKU-OLD-RETURN", 2, 250, 500);
    database
      .prepare("INSERT INTO sale_reversals (id, sale_id, user_id, kind, amount_cents, reason, idempotency_key, request_payload) VALUES (?, ?, ?, 'refund', ?, ?, ?, ?)")
      .run("legacy-reversal", "legacy-sale", "admin", 500, "Legacy refund", "legacy-refund-key", "{}");
    database.exec(partialReturnsMigration);

    assert.equal(
      database.prepare("SELECT return_status FROM sales WHERE id = 'legacy-sale'").get().return_status,
      "returned",
    );
    assert.equal(
      database.prepare("SELECT quantity_returned_units FROM sale_items WHERE id = 'legacy-line'").get().quantity_returned_units,
      20_000,
    );
  } finally {
    database.close();
  }
});

test("partial sale returns preserve cents, split tenders, stock, cash, and transactional rollback", () => {
  const database = createDatabase();
  try {
    database
      .prepare("INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)")
      .run("admin", "role-admin", "admin", "hash", "Administrator");
    database
      .prepare("INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)")
      .run("cashier", "role-cashier", "cashier", "hash", "Cashier");
    database
      .prepare("INSERT INTO cash_sessions (id, register_id, user_id, opening_balance_cents) VALUES (?, ?, ?, ?)")
      .run("return-session", "register-main", "cashier", 1000);
    database
      .prepare("INSERT INTO products (id, sku, name, price_cents) VALUES (?, ?, ?, ?)")
      .run("return-product", "SKU-PARTIAL", "Partial product", 400);
    database
      .prepare("INSERT INTO inventory (product_id, quantity) VALUES (?, ?)")
      .run("return-product", 7);
    database
      .prepare("INSERT INTO sales (id, idempotency_key, user_id, cash_session_id, subtotal_cents, discount_cents, tax_cents, total_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run("partial-sale", "partial-sale-key", "cashier", "return-session", 1001, 90, 128, 1039);
    database
      .prepare("INSERT INTO sale_items (id, sale_id, product_id, product_name, sku, quantity, unit_price_cents, unit_cost_cents, discount_cents, tax_cents, line_total_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run("partial-line", "partial-sale", "return-product", "Partial product", "SKU-PARTIAL", 3, 400, 100, 90, 128, 1039);
    database
      .prepare("INSERT INTO payments (id, sale_id, method, amount_cents) VALUES (?, ?, ?, ?)")
      .run("partial-cash", "partial-sale", "cash", 500);
    database
      .prepare("INSERT INTO payments (id, sale_id, method, amount_cents) VALUES (?, ?, ?, ?)")
      .run("partial-card", "partial-sale", "card", 539);
    database
      .prepare("INSERT INTO cash_movements (id, cash_session_id, user_id, movement_type, amount_cents, sale_id, idempotency_key) VALUES (?, ?, ?, 'sale', ?, ?, ?)")
      .run("partial-cash-in", "return-session", "cashier", 500, "partial-sale", "partial-cash-idem-key");

    const cumulative = (amount, units) => Math.floor((amount * units + 15_000) / 30_000);
    const allocatePayments = (refundCents) => {
      const balances = ["cash", "card"].map((method) => {
        const original = database
          .prepare("SELECT amount_cents FROM payments WHERE sale_id = ? AND method = ?")
          .get("partial-sale", method).amount_cents;
        const refunded = database
          .prepare("SELECT COALESCE(SUM(sale_partial_return_payments.amount_cents), 0) AS amount FROM sale_partial_return_payments JOIN sale_partial_returns ON sale_partial_returns.id = sale_partial_return_payments.return_id WHERE sale_partial_returns.sale_id = ? AND sale_partial_return_payments.method = ?")
          .get("partial-sale", method).amount;
        return { method, balance: original - refunded };
      });
      const available = balances.reduce((total, payment) => total + payment.balance, 0);
      const rows = balances.map((payment) => {
        const numerator = refundCents * payment.balance;
        return { ...payment, amount: Math.floor(numerator / available), remainder: numerator % available };
      });
      let centsLeft = refundCents - rows.reduce((total, payment) => total + payment.amount, 0);
      rows.sort((left, right) => right.remainder - left.remainder || left.method.localeCompare(right.method));
      for (let index = 0; index < centsLeft; index += 1) rows[index].amount += 1;
      return rows.filter((payment) => payment.amount > 0);
    };
    const saveReturn = (quantityUnits, idempotencyKey) => {
      const current = database
        .prepare("SELECT quantity_returned_units FROM sale_items WHERE id = ?")
        .get("partial-line").quantity_returned_units;
      const next = current + quantityUnits;
      const amount = cumulative(1039, next) - cumulative(1039, current);
      const discount = cumulative(90, next) - cumulative(90, current);
      const tax = cumulative(128, next) - cumulative(128, current);
      const payments = allocatePayments(amount);
      database.exec("BEGIN IMMEDIATE");
      try {
        const reserved = database
          .prepare("UPDATE sale_items SET quantity_returned_units = quantity_returned_units + ? WHERE id = ? AND quantity_returned_units + ? <= CAST(ROUND(quantity * 10000) AS INTEGER)")
          .run(quantityUnits, "partial-line", quantityUnits);
        if (reserved.changes !== 1) throw new Error("quantity is unavailable");
        const returnId = `partial-return-${idempotencyKey}`;
        database
          .prepare("INSERT INTO sale_partial_returns (id, sale_id, user_id, cash_session_id, amount_cents, discount_cents, tax_cents, reason, idempotency_key, request_payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .run(returnId, "partial-sale", "admin", "return-session", amount, discount, tax, "Devolución de prueba", idempotencyKey, JSON.stringify({ quantityUnits }));
        database
          .prepare("INSERT INTO sale_partial_return_items (id, return_id, sale_id, sale_item_id, quantity_units, amount_cents, discount_cents, tax_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
          .run(`${returnId}-item`, returnId, "partial-sale", "partial-line", quantityUnits, amount, discount, tax);
        for (const payment of payments) {
          database
            .prepare("INSERT INTO sale_partial_return_payments (id, return_id, method, amount_cents) VALUES (?, ?, ?, ?)")
            .run(`${returnId}-${payment.method}`, returnId, payment.method, payment.amount);
          if (payment.method === "cash") {
            database
              .prepare("INSERT INTO cash_movements (id, cash_session_id, user_id, movement_type, amount_cents, sale_id, idempotency_key) VALUES (?, ?, ?, 'cash_out', ?, ?, ?)")
              .run(`${returnId}-cash`, "return-session", "admin", payment.amount, "partial-sale", `${idempotencyKey}-cash-out`);
          }
        }
        database
          .prepare("UPDATE inventory SET quantity = quantity + ? WHERE product_id = ?")
          .run(quantityUnits / 10000, "return-product");
        database
          .prepare("INSERT INTO inventory_movements (id, product_id, user_id, movement_type, quantity, reference_type, reference_id) VALUES (?, ?, ?, 'return', ?, ?, ?)")
          .run(`${returnId}-movement`, "return-product", "admin", quantityUnits / 10000, "sale_partial_return", returnId);
        const remaining = database
          .prepare("SELECT quantity_returned_units < CAST(ROUND(quantity * 10000) AS INTEGER) AS remaining FROM sale_items WHERE sale_id = ?")
          .get("partial-sale").remaining;
        database
          .prepare("UPDATE sales SET return_status = ?, status = CASE WHEN ? = 'returned' THEN 'refunded' ELSE status END WHERE id = ?")
          .run(remaining ? "partial" : "returned", remaining ? "partial" : "returned", "partial-sale");
        database.exec("COMMIT");
        return { amount, discount, tax, payments };
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    };

    const first = saveReturn(10_000, "partial-return-key-0001");
    assert.equal(first.amount, 346);
    assert.equal(first.discount, 30);
    assert.equal(first.tax, 43);
    assert.equal(first.payments.reduce((total, payment) => total + payment.amount, 0), first.amount);
    assert.equal(database.prepare("SELECT return_status FROM sales WHERE id = 'partial-sale'").get().return_status, "partial");
    assert.equal(database.prepare("SELECT quantity FROM inventory WHERE product_id = 'return-product'").get().quantity, 8);

    const excessive = database
      .prepare("UPDATE sale_items SET quantity_returned_units = quantity_returned_units + ? WHERE id = ? AND quantity_returned_units + ? <= CAST(ROUND(quantity * 10000) AS INTEGER)")
      .run(20_001, "partial-line", 20_001);
    assert.equal(excessive.changes, 0);

    database.exec("BEGIN IMMEDIATE");
    assert.equal(
      database
        .prepare("UPDATE sale_items SET quantity_returned_units = quantity_returned_units + 10000 WHERE id = ? AND quantity_returned_units + 10000 <= CAST(ROUND(quantity * 10000) AS INTEGER)")
        .run("partial-line").changes,
      1,
    );
    database.prepare("UPDATE inventory SET quantity = quantity + 1 WHERE product_id = ?").run("return-product");
    assert.throws(() =>
      database
        .prepare("INSERT INTO sale_partial_return_payments (id, return_id, method, amount_cents) VALUES (?, ?, ?, ?)")
        .run("rollback-payment", "partial-return-partial-return-key-0001", "card", 0),
    );
    database.exec("ROLLBACK");
    assert.equal(database.prepare("SELECT quantity_returned_units FROM sale_items WHERE id = 'partial-line'").get().quantity_returned_units, 10_000);
    assert.equal(database.prepare("SELECT quantity FROM inventory WHERE product_id = 'return-product'").get().quantity, 8);

    const second = saveReturn(20_000, "partial-return-key-0002");
    assert.equal(second.amount, 693);
    assert.equal(second.discount, 60);
    assert.equal(second.tax, 85);
    assert.equal(second.payments.reduce((total, payment) => total + payment.amount, 0), second.amount);
    assert.equal(database.prepare("SELECT status FROM sales WHERE id = 'partial-sale'").get().status, "refunded");
    assert.equal(database.prepare("SELECT return_status FROM sales WHERE id = 'partial-sale'").get().return_status, "returned");
    assert.equal(database.prepare("SELECT quantity_returned_units FROM sale_items WHERE id = 'partial-line'").get().quantity_returned_units, 30_000);
    assert.equal(database.prepare("SELECT quantity FROM inventory WHERE product_id = 'return-product'").get().quantity, 10);
    assert.equal(
      database.prepare("SELECT SUM(amount_cents) AS amount FROM sale_partial_return_payments WHERE return_id IN (SELECT id FROM sale_partial_returns WHERE sale_id = ?)").get("partial-sale").amount,
      1039,
    );
    assert.equal(
      database.prepare("SELECT opening_balance_cents + SUM(CASE WHEN movement_type IN ('sale', 'cash_in') THEN amount_cents ELSE -amount_cents END) AS balance FROM cash_sessions JOIN cash_movements ON cash_movements.cash_session_id = cash_sessions.id WHERE cash_sessions.id = ? GROUP BY cash_sessions.id").get("return-session").balance,
      1000,
    );
    assert.throws(() =>
      database
        .prepare("INSERT INTO sale_partial_returns (id, sale_id, user_id, amount_cents, discount_cents, tax_cents, reason, idempotency_key, request_payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run("duplicate-key", "partial-sale", "admin", 1, 0, 0, "Duplicada", "partial-return-key-0001", "{}"),
    );
  } finally {
    database.close();
  }
});

test("partial refunds reduce report, dashboard, customer, and payment aggregates", () => {
  const database = createDatabase();
  try {
    database
      .prepare("INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)")
      .run("admin", "role-admin", "admin", "hash", "Administrator");
    database
      .prepare("INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)")
      .run("cashier", "role-cashier", "cashier", "hash", "Cashier");
    database
      .prepare("INSERT INTO customers (id, name) VALUES (?, ?)")
      .run("report-customer", "Partial return customer");
    database
      .prepare("INSERT INTO products (id, sku, name, price_cents) VALUES (?, ?, ?, ?)")
      .run("report-product", "SKU-REPORT", "Report product", 1000);
    database
      .prepare("INSERT INTO sales (id, idempotency_key, user_id, customer_id, subtotal_cents, discount_cents, tax_cents, total_cents, return_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'partial')")
      .run("report-sale", "report-sale-key", "cashier", "report-customer", 1100, 100, 100, 1000);
    database
      .prepare("INSERT INTO sale_items (id, sale_id, product_id, product_name, sku, quantity, unit_price_cents, unit_cost_cents, discount_cents, tax_cents, line_total_cents, quantity_returned_units) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run("report-line", "report-sale", "report-product", "Report product", "SKU-REPORT", 2, 550, 1, 100, 100, 1000, 10_000);
    database
      .prepare("INSERT INTO payments (id, sale_id, method, amount_cents) VALUES (?, ?, ?, ?)")
      .run("report-payment", "report-sale", "cash", 1000);
    for (const [suffix, quantityUnits] of [["a", 5000], ["b", 5000]]) {
      const returnId = `report-return-${suffix}`;
      database
        .prepare("INSERT INTO sale_partial_returns (id, sale_id, user_id, amount_cents, discount_cents, tax_cents, reason, idempotency_key, request_payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(returnId, "report-sale", "admin", 200, 20, 20, "Reporte", `report-return-key-${suffix}`, "{}");
      database
        .prepare("INSERT INTO sale_partial_return_items (id, return_id, sale_id, sale_item_id, quantity_units, amount_cents, discount_cents, tax_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .run(`${returnId}-item`, returnId, "report-sale", "report-line", quantityUnits, 200, 20, 20);
      database
        .prepare("INSERT INTO sale_partial_return_payments (id, return_id, method, amount_cents) VALUES (?, ?, ?, ?)")
        .run(`${returnId}-payment`, returnId, "cash", 200);
    }

    const report = database
      .prepare("SELECT SUM(sales.total_cents - COALESCE((SELECT SUM(amount_cents) FROM sale_partial_returns WHERE sale_partial_returns.sale_id = sales.id), 0)) AS net_sales, SUM(sales.discount_cents - COALESCE((SELECT SUM(discount_cents) FROM sale_partial_returns WHERE sale_partial_returns.sale_id = sales.id), 0)) AS net_discount, SUM(sales.tax_cents - COALESCE((SELECT SUM(tax_cents) FROM sale_partial_returns WHERE sale_partial_returns.sale_id = sales.id), 0)) AS net_tax FROM sales WHERE status = 'completed'")
      .get();
    assert.equal(report.net_sales, 600);
    assert.equal(report.net_discount, 60);
    assert.equal(report.net_tax, 60);
    const netUnits = database
      .prepare("SELECT SUM(MAX(0, quantity - quantity_returned_units / 10000.0)) AS units FROM sale_items WHERE sale_id = ?")
      .get("report-sale").units;
    assert.equal(netUnits, 1);
    const customer = database
      .prepare("SELECT SUM(sales.total_cents - COALESCE((SELECT SUM(amount_cents) FROM sale_partial_returns WHERE sale_partial_returns.sale_id = sales.id), 0)) AS lifetime_spent FROM customers LEFT JOIN sales ON sales.customer_id = customers.id AND sales.status = 'completed' WHERE customers.id = ?")
      .get("report-customer");
    assert.equal(customer.lifetime_spent, 600);

    const reportQueries = rustQueryLiterals("repositories/reports.rs");
    assert.equal(reportQueries.length, 4);
    const reportSummary = database.prepare(reportQueries[0]).get(0, 0, 0, 0, 0, 0);
    assert.equal(reportSummary.sales_total_cents, 600);
    assert.equal(reportSummary.transactions, 1);
    assert.equal(reportSummary.units_sold, 1);
    assert.equal(reportSummary.discounts_cents, 60);
    assert.equal(reportSummary.taxes_cents, 60);
    assert.equal(reportSummary.estimated_profit_cents, 539);
    const dailyReport = database.prepare(reportQueries[1]).all(0, 0);
    assert.equal(dailyReport.length, 1);
    assert.equal(dailyReport[0].total_cents, 600);
    assert.equal(dailyReport[0].transactions, 1);
    const reportPayment = database.prepare(reportQueries[2]).get(0);
    assert.equal(reportPayment.amount_cents, 600);
    assert.equal(reportPayment.transactions, 1);
    const reportProduct = database.prepare(reportQueries[3]).get(0);
    assert.equal(reportProduct.quantity_sold, 1);
    assert.equal(reportProduct.revenue_cents, 600);

    const customerQueries = rustQueryLiterals("repositories/customers.rs");
    assert.equal(customerQueries.length, 4);
    const customerRecord = database.prepare(customerQueries[0]).get(0, "", "", "", "", "", "");
    assert.equal(customerRecord.purchase_count, 1);
    assert.equal(customerRecord.lifetime_spent_cents, 600);
    assert.equal(database.prepare(customerQueries[2]).get("report-customer").id, "report-sale");

    const dashboardQueries = rustQueryLiterals("repositories/dashboard.rs");
    assert.equal(dashboardQueries.length, 5);
    const dashboardStats = database.prepare(dashboardQueries[0]).get();
    assert.equal(dashboardStats.sales_today_cents, 600);
    assert.equal(dashboardStats.transactions_today, 1);
    assert.equal(dashboardStats.items_sold_today, 1);
    assert.equal(database.prepare(dashboardQueries[2]).get().total_cents, 600);
    assert.equal(
      database.prepare(dashboardQueries[3]).all().reduce((total, day) => total + day.total_cents, 0),
      600,
    );
    assert.equal(database.prepare(dashboardQueries[4]).get().quantity_sold, 1);
  } finally {
    database.close();
  }
});

test("SQLite write locking prevents two transactions reserving the same return quantity", () => {
  const directory = mkdtempSync(join(tmpdir(), "medina-pos-return-concurrency-"));
  const databasePath = join(directory, "returns.sqlite3");
  const firstConnection = new DatabaseSync(databasePath);
  let secondConnection;
  try {
    firstConnection.exec("PRAGMA foreign_keys = ON");
    firstConnection.exec(migration);
    firstConnection
      .prepare("INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)")
      .run("admin", "role-admin", "admin", "hash", "Admin");
    firstConnection
      .prepare("INSERT INTO products (id, sku, name, price_cents) VALUES (?, ?, ?, ?)")
      .run("concurrent-product", "SKU-CONCURRENT", "Concurrent", 100);
    firstConnection
      .prepare("INSERT INTO sales (id, idempotency_key, user_id, subtotal_cents, total_cents) VALUES (?, ?, ?, ?, ?)")
      .run("concurrent-sale", "concurrent-sale-key", "admin", 100, 100);
    firstConnection
      .prepare("INSERT INTO sale_items (id, sale_id, product_id, product_name, sku, quantity, unit_price_cents, line_total_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run("concurrent-line", "concurrent-sale", "concurrent-product", "Concurrent", "SKU-CONCURRENT", 1, 100, 100);
    secondConnection = new DatabaseSync(databasePath);
    secondConnection.exec("PRAGMA foreign_keys = ON");

    firstConnection.exec("BEGIN IMMEDIATE");
    assert.equal(
      firstConnection
        .prepare("UPDATE sale_items SET quantity_returned_units = quantity_returned_units + 10000 WHERE id = ? AND quantity_returned_units + 10000 <= CAST(ROUND(quantity * 10000) AS INTEGER)")
        .run("concurrent-line").changes,
      1,
    );
    assert.throws(() => secondConnection.exec("BEGIN IMMEDIATE"), /locked/i);
    firstConnection.exec("COMMIT");

    secondConnection.exec("BEGIN IMMEDIATE");
    assert.equal(
      secondConnection
        .prepare("UPDATE sale_items SET quantity_returned_units = quantity_returned_units + 10000 WHERE id = ? AND quantity_returned_units + 10000 <= CAST(ROUND(quantity * 10000) AS INTEGER)")
        .run("concurrent-line").changes,
      0,
    );
    secondConnection.exec("ROLLBACK");
    assert.equal(
      firstConnection.prepare("SELECT quantity_returned_units FROM sale_items WHERE id = ?").get("concurrent-line").quantity_returned_units,
      10_000,
    );
  } finally {
    secondConnection?.close();
    firstConnection.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("receipt logo data is persisted as an optional setting", () => {
  const database = createDatabase();
  try {
    database
      .prepare("INSERT INTO receipt_settings (id, logo_data_uri, paper_width_mm, auto_print) VALUES (?, ?, ?, ?)")
      .run("default", "data:image/png;base64,iVBORw0KGgo=", 80, 0);
    assert.equal(
      database.prepare("SELECT logo_data_uri FROM receipt_settings WHERE id = ?").get("default").logo_data_uri,
      "data:image/png;base64,iVBORw0KGgo=",
    );
  } finally {
    database.close();
  }
});

test("business settings update as a consistent database transaction", () => {
  const database = createDatabase();
  try {
    database
      .prepare(
        "INSERT INTO business_profile (id, commercial_name, country_code) VALUES ('default', 'Medina', 'MX')",
      )
      .run();
    database
      .prepare(
        "INSERT INTO tax_settings (id, country_code, currency_code, taxes_enabled, prices_include_tax, default_tax_rate_basis_points) VALUES ('default', 'MX', 'MXN', 1, 1, 1600)",
      )
      .run();
    database
      .prepare(
        "INSERT INTO tax_rates (id, code, name, rate_basis_points) VALUES ('standard', 'standard', 'General', 1600)",
      )
      .run();
    database
      .prepare(
        "INSERT INTO inventory_settings (id, tracking_enabled, default_unit, low_stock_alerts_enabled, allow_negative_stock, barcode_format) VALUES ('default', 1, 'pieza', 1, 0, 'EAN-13')",
      )
      .run();
    database
      .prepare(
        "INSERT INTO receipt_settings (id, paper_width_mm, auto_print) VALUES ('default', 80, 0)",
      )
      .run();

    database.exec("BEGIN");
    database
      .prepare("UPDATE business_profile SET commercial_name = ? WHERE id = 'default'")
      .run("Medina Central");
    database
      .prepare("UPDATE tax_settings SET currency_code = ? WHERE id = 'default'")
      .run("USD");
    database
      .prepare("UPDATE tax_rates SET rate_basis_points = ? WHERE code = 'standard'")
      .run(825);
    database
      .prepare("UPDATE inventory_settings SET default_unit = ? WHERE id = 'default'")
      .run("unidad");
    database
      .prepare("UPDATE receipt_settings SET paper_width_mm = ? WHERE id = 'default'")
      .run(58);
    database.exec("COMMIT");

    assert.equal(
      database.prepare("SELECT commercial_name FROM business_profile").get().commercial_name,
      "Medina Central",
    );
    assert.equal(
      database.prepare("SELECT currency_code FROM tax_settings").get().currency_code,
      "USD",
    );
    assert.equal(
      database.prepare("SELECT rate_basis_points FROM tax_rates WHERE code = 'standard'").get().rate_basis_points,
      825,
    );
    assert.equal(
      database.prepare("SELECT default_unit FROM inventory_settings").get().default_unit,
      "unidad",
    );
    assert.equal(
      database.prepare("SELECT paper_width_mm FROM receipt_settings").get().paper_width_mm,
      58,
    );
    const pointOfSaleSettings = database
      .prepare(
        "SELECT tax_settings.currency_code, business_profile.commercial_name, receipt_settings.paper_width_mm, receipt_settings.auto_print FROM inventory_settings JOIN tax_settings ON tax_settings.id = 'default' JOIN business_profile ON business_profile.id = 'default' JOIN receipt_settings ON receipt_settings.id = 'default' WHERE inventory_settings.id = 'default'",
      )
      .get();
    assert.deepEqual({ ...pointOfSaleSettings }, {
      currency_code: "USD",
      commercial_name: "Medina Central",
      paper_width_mm: 58,
      auto_print: 0,
    });

    database.exec("BEGIN");
    database
      .prepare("UPDATE business_profile SET commercial_name = ? WHERE id = 'default'")
      .run("Partial update");
    assert.throws(() =>
      database
        .prepare("UPDATE receipt_settings SET paper_width_mm = ? WHERE id = 'default'")
        .run(76),
    );
    database.exec("ROLLBACK");
    assert.equal(
      database.prepare("SELECT commercial_name FROM business_profile").get().commercial_name,
      "Medina Central",
    );
  } finally {
    database.close();
  }
});

test("administrator and cashier receive distinct seeded permissions", () => {
  const database = createDatabase();
  try {
    const adminPermissions = database
      .prepare(
        "SELECT count(*) AS count FROM role_permissions WHERE role_id = 'role-admin'",
      )
      .get().count;
    const cashierPermissions = database
      .prepare(
        "SELECT count(*) AS count FROM role_permissions WHERE role_id = 'role-cashier'",
      )
      .get().count;

    assert.equal(adminPermissions, 18);
    assert.equal(cashierPermissions, 5);
    assert.equal(
      database
        .prepare(
          "SELECT count(*) AS count FROM role_permissions WHERE role_id = 'role-admin' AND permission_id = 'perm-products-manage'",
        )
        .get().count,
      1,
    );
    assert.equal(
      database
        .prepare(
          "SELECT count(*) AS count FROM role_permissions WHERE role_id = 'role-cashier' AND permission_id = 'perm-products-manage'",
        )
        .get().count,
      0,
    );
    assert.equal(
      database
        .prepare(
          "SELECT count(*) AS count FROM role_permissions WHERE role_id = 'role-cashier' AND permission_id = 'perm-cash-operate-own'",
        )
        .get().count,
      1,
    );
    assert.equal(
      database
        .prepare(
          "SELECT count(*) AS count FROM role_permissions WHERE role_id = 'role-cashier' AND permission_id = 'perm-customers-read'",
        )
        .get().count,
      1,
    );
    assert.equal(
      database
        .prepare(
          "SELECT count(*) AS count FROM role_permissions WHERE role_id = 'role-cashier' AND permission_id = 'perm-customers-manage'",
        )
        .get().count,
      0,
    );
    assert.equal(
      database
        .prepare(
          "SELECT count(*) AS count FROM role_permissions WHERE role_id = 'role-cashier' AND permission_id = 'perm-inventory-manage'",
        )
        .get().count,
      0,
    );
    assert.equal(
      database
        .prepare(
          "SELECT count(*) AS count FROM role_permissions WHERE role_id = 'role-admin' AND permission_id = 'perm-purchases-manage'",
        )
        .get().count,
      1,
    );
    assert.equal(
      database
        .prepare(
          "SELECT count(*) AS count FROM role_permissions WHERE role_id = 'role-cashier' AND permission_id = 'perm-purchases-manage'",
        )
        .get().count,
      0,
    );
    assert.equal(
      database
        .prepare(
          "SELECT count(*) AS count FROM role_permissions WHERE role_id = 'role-admin' AND permission_id = 'perm-settings-manage'",
        )
        .get().count,
      1,
    );
    assert.equal(
      database
        .prepare(
          "SELECT count(*) AS count FROM role_permissions WHERE role_id = 'role-cashier' AND permission_id = 'perm-settings-manage'",
        )
        .get().count,
      0,
    );
    assert.equal(
      database
        .prepare(
          "SELECT count(*) AS count FROM role_permissions WHERE role_id = 'role-admin' AND permission_id = 'perm-backups-manage'",
        )
        .get().count,
      1,
    );
    assert.equal(
      database
        .prepare(
          "SELECT count(*) AS count FROM role_permissions WHERE role_id = 'role-cashier' AND permission_id = 'perm-backups-manage'",
        )
        .get().count,
      0,
    );
    assert.equal(
      database
        .prepare(
          "SELECT count(*) AS count FROM role_permissions WHERE role_id = 'role-admin' AND permission_id = 'perm-sales-refund'",
        )
        .get().count,
      1,
    );
    assert.equal(
      database
        .prepare(
          "SELECT count(*) AS count FROM role_permissions WHERE role_id = 'role-cashier' AND permission_id = 'perm-sales-refund'",
        )
        .get().count,
      0,
    );
  } finally {
    database.close();
  }
});

test("a sale reversal restores tracked stock, reverses cash once, and is admin-only", () => {
  const database = createDatabase();
  try {
    database
      .prepare(
        "INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)",
      )
      .run("admin", "role-admin", "admin", "test-hash", "Administrator");
    database
      .prepare(
        "INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)",
      )
      .run("cashier", "role-cashier", "cashier", "test-hash", "Cashier");
    database
      .prepare("INSERT INTO cash_sessions (id, register_id, user_id, opening_balance_cents) VALUES (?, ?, ?, ?)")
      .run("cash-session", "register-main", "cashier", 5000);
    database
      .prepare("INSERT INTO products (id, sku, name, price_cents) VALUES (?, ?, ?, ?)")
      .run("product", "SKU-RETURN", "Returned product", 1000);
    database
      .prepare("INSERT INTO inventory (product_id, quantity) VALUES (?, ?)")
      .run("product", 0);
    database
      .prepare(
        "INSERT INTO sales (id, receipt_number, idempotency_key, user_id, cash_session_id, subtotal_cents, total_cents) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run("sale", "MP-20261226-REVERSAL", "sale-key-reversal", "cashier", "cash-session", 1000, 1000);
    database
      .prepare(
        "INSERT INTO sale_items (id, sale_id, product_id, product_name, sku, quantity, unit_price_cents, unit_cost_cents, line_total_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run("sale-item", "sale", "product", "Returned product", "SKU-RETURN", 1, 1000, 400, 1000);
    database
      .prepare("INSERT INTO payments (id, sale_id, method, amount_cents) VALUES (?, ?, ?, ?)")
      .run("payment", "sale", "cash", 1000);
    database
      .prepare(
        "INSERT INTO cash_movements (id, cash_session_id, user_id, movement_type, amount_cents, sale_id, idempotency_key) VALUES (?, ?, ?, 'sale', ?, ?, ?)",
      )
      .run("cash-sale", "cash-session", "cashier", 1000, "sale", "original-cash-idempotency-key");

    database.exec("BEGIN");
    database
      .prepare(
        "INSERT INTO sale_reversals (id, sale_id, user_id, cash_session_id, kind, amount_cents, reason, idempotency_key, request_payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run("reversal", "sale", "admin", "cash-session", "refund", 1000, "Prueba", "refund-idempotency-key", '{"kind":"refund"}');
    database
      .prepare(
        "INSERT INTO sale_reversal_payments (id, reversal_id, method, amount_cents) VALUES (?, ?, ?, ?)",
      )
      .run("reversal-payment", "reversal", "cash", 1000);
    database
      .prepare("UPDATE inventory SET quantity = quantity + ? WHERE product_id = ?")
      .run(1, "product");
    database
      .prepare(
        "INSERT INTO inventory_movements (id, product_id, user_id, movement_type, quantity, unit_cost_cents, reference_type, reference_id) VALUES (?, ?, ?, 'return', ?, ?, ?, ?)",
      )
      .run("return-movement", "product", "admin", 1, 400, "sale_reversal", "reversal");
    database
      .prepare(
        "INSERT INTO cash_movements (id, cash_session_id, user_id, movement_type, amount_cents, sale_id, idempotency_key) VALUES (?, ?, ?, 'cash_out', ?, ?, ?)",
      )
      .run("cash-refund", "cash-session", "admin", 1000, "sale", "refund-cash-idempotency-key");
    database.prepare("UPDATE sales SET status = 'refunded' WHERE id = ? AND status = 'completed'").run("sale");
    database.exec("COMMIT");

    assert.equal(database.prepare("SELECT status FROM sales WHERE id = 'sale'").get().status, "refunded");
    assert.equal(database.prepare("SELECT quantity FROM inventory WHERE product_id = 'product'").get().quantity, 1);
    assert.equal(
      database
        .prepare(
          "SELECT cash_sessions.opening_balance_cents + SUM(CASE WHEN cash_movements.movement_type IN ('sale', 'cash_in') THEN cash_movements.amount_cents ELSE -cash_movements.amount_cents END) AS balance FROM cash_sessions JOIN cash_movements ON cash_movements.cash_session_id = cash_sessions.id WHERE cash_sessions.id = ? GROUP BY cash_sessions.id",
        )
        .get("cash-session").balance,
      5000,
    );
    assert.throws(() =>
      database
        .prepare(
          "INSERT INTO sale_reversals (id, sale_id, user_id, kind, amount_cents, reason, idempotency_key, request_payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .run("duplicate-reversal", "sale", "admin", "refund", 1000, "Duplicada", "other-refund-key", "{}"),
    );
    database
      .prepare(
        "INSERT INTO sales (id, idempotency_key, user_id, cash_session_id, subtotal_cents, total_cents) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run("sale-2", "sale-key-reversal-2", "cashier", "cash-session", 1000, 1000);
    database
      .prepare("INSERT INTO payments (id, sale_id, method, amount_cents) VALUES (?, ?, ?, ?)")
      .run("payment-2", "sale-2", "cash", 1000);
    database
      .prepare(
        "INSERT INTO cash_movements (id, cash_session_id, user_id, movement_type, amount_cents, sale_id, idempotency_key) VALUES (?, ?, ?, 'sale', ?, ?, ?)",
      )
      .run("cash-sale-2", "cash-session", "cashier", 1000, "sale-2", "original-cash-idempotency-key-2");
    assert.throws(() =>
      database
        .prepare(
          "INSERT INTO sale_reversals (id, sale_id, user_id, kind, amount_cents, reason, idempotency_key, request_payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .run("duplicate-key-reversal", "sale-2", "admin", "refund", 1000, "Duplicada", "refund-idempotency-key", "{}"),
    );
    assert.throws(() =>
      database
        .prepare(
          "INSERT INTO sale_reversal_payments (id, reversal_id, method, amount_cents) VALUES (?, ?, ?, ?)",
        )
        .run("orphan-reversal-payment", "missing-reversal", "cash", 100),
    );
    database.exec("BEGIN");
    let transactionError;
    try {
        database
          .prepare(
            "INSERT INTO sale_reversals (id, sale_id, user_id, cash_session_id, kind, amount_cents, reason, idempotency_key, request_payload) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          )
          .run("rolled-back-reversal", "sale-2", "admin", "cash-session", "refund", 1000, "Falla de prueba", "rollback-reversal-key", "{}");
        database
          .prepare(
            "INSERT INTO sale_reversal_payments (id, reversal_id, method, amount_cents) VALUES (?, ?, ?, ?)",
          )
          .run("rolled-back-payment", "rolled-back-reversal", "cash", 1000);
        database.prepare("UPDATE inventory SET quantity = quantity + 1 WHERE product_id = ?").run("product");
        database
          .prepare(
            "INSERT INTO inventory_movements (id, product_id, user_id, movement_type, quantity, reference_type, reference_id) VALUES (?, ?, ?, 'return', ?, ?, ?)",
          )
          .run("rolled-back-return", "product", "admin", 1, "sale_reversal", "rolled-back-reversal");
        database
          .prepare(
            "INSERT INTO cash_movements (id, cash_session_id, user_id, movement_type, amount_cents, sale_id, idempotency_key) VALUES (?, ?, ?, 'cash_out', ?, ?, ?)",
          )
          .run("rolled-back-cash", "cash-session", "admin", 1000, "sale-2", "rollback-cash-key");
        database.prepare("UPDATE sales SET status = 'refunded' WHERE id = ?").run("sale-2");
        database
          .prepare(
            "INSERT INTO sale_reversal_payments (id, reversal_id, method, amount_cents) VALUES (?, ?, ?, ?)",
          )
          .run("invalid-reversal-payment", "rolled-back-reversal", "cash", 0);
        database.exec("COMMIT");
    } catch (error) {
        transactionError = error;
        database.exec("ROLLBACK");
    }
    assert.match(String(transactionError), /CHECK constraint failed/);
    assert.equal(database.prepare("SELECT status FROM sales WHERE id = 'sale-2'").get().status, "completed");
    assert.equal(database.prepare("SELECT quantity FROM inventory WHERE product_id = 'product'").get().quantity, 1);
    assert.equal(
        database.prepare("SELECT count(*) AS count FROM sale_reversals WHERE sale_id = 'sale-2'").get().count,
        0,
    );
    assert.equal(
        database
          .prepare(
            "SELECT cash_sessions.opening_balance_cents + SUM(CASE WHEN cash_movements.movement_type IN ('sale', 'cash_in') THEN cash_movements.amount_cents ELSE -cash_movements.amount_cents END) AS balance FROM cash_sessions JOIN cash_movements ON cash_movements.cash_session_id = cash_sessions.id WHERE cash_sessions.id = ? GROUP BY cash_sessions.id",
          )
          .get("cash-session").balance,
        6000,
    );
  } finally {
    database.close();
  }
});

test("a cash register cannot have two open sessions", () => {
  const database = createDatabase();
  try {
    database
      .prepare(
        "INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)",
      )
      .run("user", "role-cashier", "cashier", "test-hash", "Cashier");
    database
      .prepare("INSERT INTO cash_registers (id, name) VALUES (?, ?)")
      .run("register", "Main");

    const insertSession = database.prepare(
      "INSERT INTO cash_sessions (id, register_id, user_id, opening_balance_cents) VALUES (?, ?, ?, ?)",
    );
    insertSession.run("session-1", "register", "user", 0);
    assert.throws(() => insertSession.run("session-2", "register", "user", 0));
  } finally {
    database.close();
  }
});

test("POS sale assignment selects the same latest open cash session shown by the register", () => {
  const database = createDatabase();
  try {
    database
      .prepare(
        "INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)",
      )
      .run("cashier", "role-cashier", "cashier", "test-hash", "Cashier");
    database
      .prepare("INSERT INTO cash_registers (id, name) VALUES (?, ?)")
      .run("register-secondary", "Caja secundaria");
    database
      .prepare(
        "INSERT INTO cash_sessions (id, register_id, user_id, opening_balance_cents, opened_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run("session-a", "register-main", "cashier", 1000, "2026-12-26 11:00:00");
    database
      .prepare(
        "INSERT INTO cash_sessions (id, register_id, user_id, opening_balance_cents, opened_at) VALUES (?, ?, ?, ?, ?)",
      )
      .run("session-z", "register-secondary", "cashier", 2000, "2026-12-26 11:00:00");

    const saleSession = database
      .prepare(
        "SELECT id FROM cash_sessions WHERE user_id = ? AND status = 'open' ORDER BY opened_at DESC, id DESC LIMIT 1",
      )
      .get("cashier").id;
    const registerSession = database
      .prepare(
        "SELECT cash_sessions.id FROM cash_sessions JOIN cash_registers ON cash_registers.id = cash_sessions.register_id JOIN users ON users.id = cash_sessions.user_id LEFT JOIN cash_movements ON cash_movements.cash_session_id = cash_sessions.id WHERE (? = 1 OR cash_sessions.user_id = ?) AND cash_sessions.status = 'open' GROUP BY cash_sessions.id ORDER BY (cash_sessions.user_id = ?) DESC, cash_sessions.opened_at DESC, cash_sessions.id DESC LIMIT 1",
      )
      .get(0, "cashier", "cashier").id;

    assert.equal(saleSession, "session-z");
    assert.equal(saleSession, registerSession);
  } finally {
    database.close();
  }
});

test("inventory enforces product references and applies negative-stock settings", () => {
  const database = createDatabase();
  try {
    assert.throws(
      () =>
        database
          .prepare("INSERT INTO inventory (product_id, quantity) VALUES (?, ?)")
          .run("missing-product", 1),
      /FOREIGN KEY constraint failed/,
    );
  } finally {
    database.close();
  }

  const databaseWithProduct = createDatabase();
  try {
    databaseWithProduct
      .prepare("INSERT INTO products (id, sku, name, price_cents) VALUES (?, ?, ?, ?)")
      .run("product", "SKU-1", "Test product", 100);
    const changeStock = databaseWithProduct.prepare(
      "UPDATE inventory SET quantity = quantity - ? WHERE product_id = ? AND (? = 1 OR quantity >= ?)",
    );
    databaseWithProduct
      .prepare("INSERT INTO inventory (product_id, quantity) VALUES (?, ?)")
      .run("product", 0);
    assert.equal(changeStock.run(1, "product", 0, 1).changes, 0);
    assert.equal(changeStock.run(1, "product", 1, 1).changes, 1);
    assert.equal(
      databaseWithProduct
        .prepare("SELECT quantity FROM inventory WHERE product_id = ?")
        .get("product").quantity,
      -1,
    );
  } finally {
    databaseWithProduct.close();
  }
});

test("products enforce unique SKU and barcode regardless of case", () => {
  const database = createDatabase();
  try {
    const insertProduct = database.prepare(
      "INSERT INTO products (id, sku, barcode, name, price_cents) VALUES (?, ?, ?, ?, ?)",
    );
    insertProduct.run("product-1", "SKU-1", "BAR-1", "First product", 100);
    assert.throws(() =>
      insertProduct.run("product-2", "sku-1", "BAR-2", "Duplicate SKU", 100),
    );
    assert.throws(() =>
      insertProduct.run("product-3", "SKU-3", "bar-1", "Duplicate barcode", 100),
    );
  } finally {
    database.close();
  }
});

test("cash movements calculate the expected balance and reject duplicate operation keys", () => {
  const database = createDatabase();
  try {
    database
      .prepare(
        "INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)",
      )
      .run("cashier", "role-cashier", "cashier", "test-hash", "Cashier");
    database
      .prepare(
        "INSERT INTO cash_sessions (id, register_id, user_id, opening_balance_cents, idempotency_key) VALUES (?, ?, ?, ?, ?)",
      )
      .run("cash-session", "register-main", "cashier", 10000, "open-session-unique-key");

    const insertMovement = database.prepare(
      "INSERT INTO cash_movements (id, cash_session_id, user_id, movement_type, amount_cents, idempotency_key) VALUES (?, ?, ?, ?, ?, ?)",
    );
    insertMovement.run("movement-in", "cash-session", "cashier", "cash_in", 2000, "cash-in-unique-key");
    insertMovement.run("movement-sale", "cash-session", "cashier", "sale", 3000, "cash-sale-unique-key");
    insertMovement.run("movement-out", "cash-session", "cashier", "cash_out", 500, "cash-out-unique-key");
    insertMovement.run("movement-expense", "cash-session", "cashier", "expense", 1000, "expense-unique-key");

    const expectedBalance = database
      .prepare(
        "SELECT cash_sessions.opening_balance_cents + COALESCE(SUM(CASE WHEN cash_movements.movement_type IN ('sale', 'cash_in') THEN cash_movements.amount_cents ELSE -cash_movements.amount_cents END), 0) AS balance FROM cash_sessions LEFT JOIN cash_movements ON cash_movements.cash_session_id = cash_sessions.id WHERE cash_sessions.id = ? GROUP BY cash_sessions.id",
      )
      .get("cash-session").balance;
    assert.equal(expectedBalance, 13500);
    assert.throws(() =>
      insertMovement.run("duplicate", "cash-session", "cashier", "cash_in", 2000, "cash-in-unique-key"),
    );
  } finally {
    database.close();
  }
});

test("sales persist split payments, change, tax treatment snapshots and inventory movements", () => {
  const database = createDatabase();
  try {
    database
      .prepare(
        "INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)",
      )
      .run("cashier", "role-cashier", "cashier", "test-hash", "Cashier");
    database
      .prepare(
        "INSERT INTO cash_sessions (id, register_id, user_id, opening_balance_cents, idempotency_key) VALUES (?, ?, ?, ?, ?)",
      )
      .run("cash-session", "register-main", "cashier", 5000, "open-sales-session-key");
    database
      .prepare("INSERT INTO products (id, sku, name, price_cents) VALUES (?, ?, ?, ?)")
      .run("product", "SKU-SALE", "Test product", 900);
    database
      .prepare("INSERT INTO inventory (product_id, quantity) VALUES (?, ?)")
      .run("product", 5);

    database
      .prepare(
        "INSERT INTO sales (id, receipt_number, request_payload, idempotency_key, user_id, cash_session_id, subtotal_cents, tax_cents, total_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run("sale", "MP-20261226-12345678", '{"items":[]}', "sale-idempotency-key", "cashier", "cash-session", 900, 0, 900);
    database
      .prepare(
        "INSERT INTO sale_items (id, sale_id, product_id, product_name, sku, quantity, unit_price_cents, unit_cost_cents, line_total_cents, price_includes_tax) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run("sale-item", "sale", "product", "Test product", "SKU-SALE", 1, 900, 500, 900, 1);
    database
      .prepare(
        "INSERT INTO payments (id, sale_id, method, amount_cents, cash_received_cents, change_cents) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run("payment-cash", "sale", "cash", 400, 500, 100);
    database
      .prepare(
        "INSERT INTO payments (id, sale_id, method, amount_cents, reference) VALUES (?, ?, ?, ?, ?)",
      )
      .run("payment-card", "sale", "card", 500, "AUTH-42");
    database
      .prepare(
        "INSERT INTO cash_movements (id, cash_session_id, user_id, movement_type, amount_cents, sale_id, idempotency_key) VALUES (?, ?, ?, 'sale', ?, ?, ?)",
      )
      .run("cash-sale", "cash-session", "cashier", 400, "sale", "sale-cash-split-key");
    database
      .prepare(
        "INSERT INTO inventory_movements (id, product_id, user_id, movement_type, quantity, reference_type, reference_id) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run("stock-out", "product", "cashier", "sale", 1, "sale", "sale");

    const sale = database
      .prepare(
        "SELECT sales.receipt_number, sales.total_cents, SUM(payments.amount_cents) AS paid_cents, COUNT(payments.id) AS payment_count FROM sales JOIN payments ON payments.sale_id = sales.id WHERE sales.id = ? GROUP BY sales.id",
      )
      .get("sale");
    assert.equal(sale.receipt_number, "MP-20261226-12345678");
    assert.equal(sale.total_cents, 900);
    assert.equal(sale.paid_cents, sale.total_cents);
    assert.equal(sale.payment_count, 2);
    assert.equal(
      database
        .prepare("SELECT price_includes_tax FROM sale_items WHERE id = ?")
        .get("sale-item").price_includes_tax,
      1,
    );
    database.prepare("UPDATE products SET price_includes_tax = 0 WHERE id = ?").run("product");
    assert.equal(
      database
        .prepare("SELECT price_includes_tax FROM sale_items WHERE id = ?")
        .get("sale-item").price_includes_tax,
      1,
    );
    const cashPayment = database
      .prepare("SELECT amount_cents, cash_received_cents, change_cents FROM payments WHERE sale_id = ? AND method = 'cash'")
      .get("sale");
    assert.equal(cashPayment.cash_received_cents - cashPayment.amount_cents, cashPayment.change_cents);
    assert.equal(
      database
        .prepare("SELECT amount_cents FROM cash_movements WHERE sale_id = ? AND movement_type = 'sale'")
        .get("sale").amount_cents,
      400,
    );
    assert.throws(() =>
      database
        .prepare(
          "INSERT INTO sales (id, receipt_number, idempotency_key, user_id, subtotal_cents, total_cents) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run("duplicate-sale", "MP-20261226-87654321", "sale-idempotency-key", "cashier", 100, 100),
    );
  } finally {
    database.close();
  }
});

test("customer summaries count completed purchases and hide inactive customers by default", () => {
  const database = createDatabase();
  try {
    database
      .prepare(
        "INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)",
      )
      .run("admin", "role-admin", "admin", "test-hash", "Administrator");
    database
      .prepare("INSERT INTO customers (id, name, email, address) VALUES (?, ?, ?, ?)")
      .run("customer-active", "Frequent customer", "client@example.com", "Main street");
    database
      .prepare("INSERT INTO customers (id, name, active) VALUES (?, ?, 0)")
      .run("customer-inactive", "Inactive customer");
    database
      .prepare(
        "INSERT INTO sales (id, idempotency_key, user_id, customer_id, status, subtotal_cents, total_cents) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run("completed-sale", "completed-sale-key", "admin", "customer-active", "completed", 4200, 4200);
    database
      .prepare(
        "INSERT INTO sales (id, idempotency_key, user_id, customer_id, status, subtotal_cents, total_cents) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run("void-sale", "void-sale-key", "admin", "customer-active", "voided", 900, 900);

    const customers = database
      .prepare(
        "SELECT customers.id, customers.address, COUNT(sales.id) AS purchase_count, COALESCE(SUM(sales.total_cents), 0) AS lifetime_spent_cents FROM customers LEFT JOIN sales ON sales.customer_id = customers.id AND sales.status = 'completed' WHERE (? = 1 OR customers.active = 1) AND (? = '' OR customers.name LIKE '%' || ? || '%' COLLATE NOCASE OR customers.email LIKE '%' || ? || '%' COLLATE NOCASE OR customers.phone LIKE '%' || ? || '%' COLLATE NOCASE OR customers.address LIKE '%' || ? || '%' COLLATE NOCASE OR customers.tax_id LIKE '%' || ? || '%' COLLATE NOCASE) GROUP BY customers.id ORDER BY customers.name COLLATE NOCASE LIMIT 500",
      )
      .all(0, "", "", "", "", "", "");

    assert.equal(customers.length, 1);
    assert.equal(customers[0].id, "customer-active");
    assert.equal(customers[0].purchase_count, 1);
    assert.equal(customers[0].lifetime_spent_cents, 4200);
    assert.equal(customers[0].address, "Main street");

    const posOptions = database
      .prepare(
        "SELECT id, name, phone, email FROM customers WHERE active = 1 AND (name LIKE ? COLLATE NOCASE OR phone LIKE ? COLLATE NOCASE OR email LIKE ? COLLATE NOCASE) ORDER BY name COLLATE NOCASE LIMIT 20",
      )
      .all("%example.com%", "%example.com%", "%example.com%");
    assert.deepEqual(posOptions.map((customer) => ({ ...customer })), [{
      id: "customer-active",
      name: "Frequent customer",
      phone: null,
      email: "client@example.com",
    }]);

    const history = database
      .prepare(
        "SELECT id FROM sales WHERE customer_id = ? AND status = 'completed' ORDER BY created_at DESC, id DESC LIMIT 100",
      )
      .all("customer-active");
    assert.deepEqual(history.map((sale) => sale.id), ["completed-sale"]);
  } finally {
    database.close();
  }
});

test("supplier directory summarizes only received purchases and filters inactive suppliers", () => {
  const database = createDatabase();
  try {
    database
      .prepare(
        "INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)",
      )
      .run("admin", "role-admin", "admin", "test-hash", "Administrator");
    database
      .prepare("INSERT INTO suppliers (id, name, email, active) VALUES (?, ?, ?, ?)")
      .run("supplier-active", "Central Distributor", "orders@example.com", 1);
    database
      .prepare("INSERT INTO suppliers (id, name, active) VALUES (?, ?, ?)")
      .run("supplier-inactive", "Inactive Distributor", 0);
    const insertPurchase = database.prepare(
      "INSERT INTO purchases (id, supplier_id, user_id, status, subtotal_cents, total_cents) VALUES (?, ?, ?, ?, ?, ?)",
    );
    insertPurchase.run("purchase-received", "supplier-active", "admin", "received", 8000, 8000);
    insertPurchase.run("purchase-ordered", "supplier-active", "admin", "ordered", 15000, 15000);
    insertPurchase.run("purchase-cancelled", "supplier-active", "admin", "cancelled", 4000, 4000);

    const supplierQuery =
      "SELECT suppliers.id, suppliers.name, suppliers.email, suppliers.active, suppliers.created_at, COUNT(CASE WHEN purchases.status = 'received' THEN purchases.id END) AS purchase_count, COALESCE(SUM(CASE WHEN purchases.status = 'received' THEN purchases.total_cents ELSE 0 END), 0) AS total_purchase_cents FROM suppliers LEFT JOIN purchases ON purchases.supplier_id = suppliers.id WHERE (? = 1 OR suppliers.active = 1) AND (? = '' OR suppliers.name LIKE '%' || ? || '%' COLLATE NOCASE OR suppliers.email LIKE '%' || ? || '%' COLLATE NOCASE OR suppliers.phone LIKE '%' || ? || '%' COLLATE NOCASE OR suppliers.tax_id LIKE '%' || ? || '%' COLLATE NOCASE OR suppliers.address LIKE '%' || ? || '%' COLLATE NOCASE) GROUP BY suppliers.id ORDER BY suppliers.name COLLATE NOCASE LIMIT 500";
    const activeSuppliers = database
      .prepare(supplierQuery)
      .all(0, "", "", "", "", "", "");
    assert.equal(activeSuppliers.length, 1);
    assert.equal(activeSuppliers[0].id, "supplier-active");
    assert.equal(activeSuppliers[0].purchase_count, 1);
    assert.equal(activeSuppliers[0].total_purchase_cents, 8000);

    const allSuppliers = database
      .prepare(supplierQuery)
      .all(1, "inactive", "inactive", "inactive", "inactive", "inactive", "inactive");
    assert.equal(allSuppliers.length, 1);
    assert.equal(allSuppliers[0].id, "supplier-inactive");
  } finally {
    database.close();
  }
});

test("received purchases preserve supplier history and enforce idempotency", () => {
  const database = createDatabase();
  try {
    database
      .prepare(
        "INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)",
      )
      .run("admin", "role-admin", "admin", "test-hash", "Administrator");
    database
      .prepare("INSERT INTO suppliers (id, name) VALUES (?, ?)")
      .run("supplier", "Supplier");
    database
      .prepare("INSERT INTO products (id, sku, name, price_cents) VALUES (?, ?, ?, ?)")
      .run("product", "SKU-RECEIVE", "Received product", 200);
    database
      .prepare("INSERT INTO inventory (product_id, quantity) VALUES (?, ?)")
      .run("product", 3);

    const insertPurchase = database.prepare(
      "INSERT INTO purchases (id, supplier_id, user_id, status, subtotal_cents, total_cents, idempotency_key, request_payload) VALUES (?, ?, ?, 'received', ?, ?, ?, ?)",
    );
    insertPurchase.run("purchase", "supplier", "admin", 1250, 1250, "purchase-key", '{"items":[]}');
    database
      .prepare(
        "INSERT INTO purchase_items (id, purchase_id, product_id, quantity, unit_cost_cents, line_total_cents) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run("purchase-item", "purchase", "product", 2.5, 500, 1250);
    database
      .prepare(
        "INSERT INTO inventory_movements (id, product_id, user_id, movement_type, quantity, unit_cost_cents, reference_type, reference_id) VALUES (?, ?, ?, 'purchase', ?, ?, 'purchase', ?)",
      )
      .run("purchase-movement", "product", "admin", 2.5, 500, "purchase");
    database
      .prepare("UPDATE inventory SET quantity = quantity + ? WHERE product_id = ?")
      .run(2.5, "product");

    assert.throws(() =>
      insertPurchase.run("duplicate-purchase", "supplier", "admin", 1250, 1250, "purchase-key", '{"items":[]}'),
    );
    assert.equal(
      database.prepare("SELECT quantity FROM inventory WHERE product_id = ?").get("product").quantity,
      5.5,
    );
    assert.equal(
      database
        .prepare("SELECT COUNT(*) AS count FROM purchases WHERE supplier_id = ? AND status = 'received'")
        .get("supplier").count,
      1,
    );
    assert.equal(
      database
        .prepare("SELECT COUNT(*) AS count FROM inventory_movements WHERE reference_type = 'purchase' AND reference_id = ?")
        .get("purchase").count,
      1,
    );
    const purchaseQuery = database.prepare(
      "SELECT purchases.id, purchases.supplier_id, suppliers.name AS supplier_name, users.display_name AS user_name, purchases.status, purchases.subtotal_cents, purchases.total_cents, purchases.notes, purchases.created_at, (SELECT COUNT(*) FROM purchase_items WHERE purchase_items.purchase_id = purchases.id) AS item_count FROM purchases LEFT JOIN suppliers ON suppliers.id = purchases.supplier_id JOIN users ON users.id = purchases.user_id WHERE (? = '' OR COALESCE(suppliers.name, '') LIKE '%' || ? || '%' COLLATE NOCASE OR purchases.notes LIKE '%' || ? || '%' COLLATE NOCASE OR EXISTS (SELECT 1 FROM purchase_items JOIN products ON products.id = purchase_items.product_id WHERE purchase_items.purchase_id = purchases.id AND (products.name LIKE '%' || ? || '%' COLLATE NOCASE OR products.sku LIKE '%' || ? || '%' COLLATE NOCASE))) ORDER BY purchases.created_at DESC, purchases.id DESC LIMIT 200",
    );
    const purchase = purchaseQuery.get("Supplier", "Supplier", "Supplier", "Supplier", "Supplier");
    assert.equal(purchase.id, "purchase");
    assert.equal(purchase.item_count, 1);
    const purchaseItem = database
      .prepare(
        "SELECT purchase_items.id, purchase_items.product_id, products.name AS product_name, products.sku, purchase_items.quantity, purchase_items.unit_cost_cents, purchase_items.line_total_cents FROM purchase_items JOIN products ON products.id = purchase_items.product_id WHERE purchase_items.purchase_id = ? ORDER BY products.name COLLATE NOCASE",
      )
      .get("purchase");
    assert.equal(purchaseItem.product_name, "Received product");
    assert.equal(purchaseItem.line_total_cents, 1250);
  } finally {
    database.close();
  }
});

test("inventory adjustment keys are unique and outgoing stock cannot become negative", () => {
  const database = createDatabase();
  try {
    database
      .prepare(
        "INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)",
      )
      .run("admin", "role-admin", "admin", "test-hash", "Administrator");
    database
      .prepare("INSERT INTO products (id, sku, name, price_cents) VALUES (?, ?, ?, ?)")
      .run("product", "SKU-STOCK", "Stock product", 100);
    database
      .prepare("INSERT INTO inventory (product_id, quantity) VALUES (?, ?)")
      .run("product", 4);

    const removeStock = database.prepare(
      "UPDATE inventory SET quantity = quantity - ? WHERE product_id = ? AND quantity >= ?",
    );
    assert.equal(removeStock.run(5, "product", 5).changes, 0);
    assert.equal(removeStock.run(1.25, "product", 1.25).changes, 1);
    database
      .prepare(
        "INSERT INTO inventory_movements (id, product_id, user_id, movement_type, quantity, idempotency_key, request_payload) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run("movement", "product", "admin", "adjustment_out", 1.25, "inventory-adjustment-key", '{"quantity":1.25}');
    assert.throws(() =>
      database
        .prepare(
          "INSERT INTO inventory_movements (id, product_id, user_id, movement_type, quantity, idempotency_key, request_payload) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .run("duplicate-movement", "product", "admin", "adjustment_out", 1, "inventory-adjustment-key", '{"quantity":1}'),
    );
    assert.equal(
      database.prepare("SELECT quantity FROM inventory WHERE product_id = ?").get("product").quantity,
      2.75,
    );
  } finally {
    database.close();
  }
});

test("dashboard aggregates real sales, inventory alerts, product trends and open cash", () => {
  const database = createDatabase();
  try {
    database
      .prepare(
        "INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)",
      )
      .run("admin", "role-admin", "admin", "test-hash", "Administrator");
    database
      .prepare(
        "INSERT INTO inventory_settings (id, tracking_enabled, default_unit, low_stock_alerts_enabled, allow_negative_stock, barcode_format) VALUES ('default', 1, 'pieza', 1, 0, 'CODE128')",
      )
      .run();
    database
      .prepare("INSERT INTO products (id, sku, name, price_cents) VALUES (?, ?, ?, ?)")
      .run("product", "SKU-DASH", "Dashboard product", 400);
    database
      .prepare("INSERT INTO inventory (product_id, quantity, minimum_quantity) VALUES (?, ?, ?)")
      .run("product", 2, 5);
    database
      .prepare(
        "INSERT INTO cash_sessions (id, register_id, user_id, opening_balance_cents, idempotency_key) VALUES (?, ?, ?, ?, ?)",
      )
      .run("cash-session", "register-main", "admin", 1000, "dashboard-session-key");
    database
      .prepare(
        "INSERT INTO sales (id, idempotency_key, user_id, cash_session_id, subtotal_cents, total_cents) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run("sale", "dashboard-sale-key", "admin", "cash-session", 400, 400);
    database
      .prepare(
        "INSERT INTO sale_items (id, sale_id, product_id, product_name, sku, quantity, unit_price_cents, line_total_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run("item", "sale", "product", "Dashboard product", "SKU-DASH", 1, 400, 400);
    database
      .prepare(
        "INSERT INTO cash_movements (id, cash_session_id, user_id, movement_type, amount_cents, idempotency_key) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run("cash-sale", "cash-session", "admin", "sale", 400, "dashboard-cash-sale-key");

    const stats = database
      .prepare(
        "SELECT (SELECT COALESCE(SUM(total_cents), 0) FROM sales WHERE status = 'completed' AND date(created_at, 'localtime') = date('now', 'localtime')) AS sales_today_cents, (SELECT COUNT(*) FROM sales WHERE status = 'completed' AND date(created_at, 'localtime') = date('now', 'localtime')) AS transactions_today, (SELECT COALESCE(SUM(sale_items.quantity), 0) FROM sale_items JOIN sales ON sales.id = sale_items.sale_id WHERE sales.status = 'completed' AND date(sales.created_at, 'localtime') = date('now', 'localtime')) AS items_sold_today, (SELECT COUNT(*) FROM inventory JOIN products ON products.id = inventory.product_id JOIN inventory_settings ON inventory_settings.id = 'default' WHERE products.active = 1 AND inventory_settings.tracking_enabled = 1 AND inventory_settings.low_stock_alerts_enabled = 1 AND inventory.quantity <= inventory.minimum_quantity) AS low_stock_count, (SELECT COUNT(*) FROM cash_sessions WHERE status = 'open') AS open_cash_sessions, (SELECT COALESCE(SUM(cash_sessions.opening_balance_cents + COALESCE((SELECT SUM(CASE WHEN cash_movements.movement_type IN ('sale', 'cash_in') THEN cash_movements.amount_cents ELSE -cash_movements.amount_cents END) FROM cash_movements WHERE cash_movements.cash_session_id = cash_sessions.id), 0)), 0) FROM cash_sessions WHERE status = 'open') AS expected_cash_cents",
      )
      .get();
    assert.equal(stats.sales_today_cents, 400);
    assert.equal(stats.transactions_today, 1);
    assert.equal(stats.items_sold_today, 1);
    assert.equal(stats.low_stock_count, 1);
    assert.equal(stats.open_cash_sessions, 1);
    assert.equal(stats.expected_cash_cents, 1400);

    const lowStock = database
      .prepare(
        "SELECT products.id AS product_id, products.name, products.sku, inventory.quantity, inventory.minimum_quantity, products.unit FROM inventory JOIN products ON products.id = inventory.product_id JOIN inventory_settings ON inventory_settings.id = 'default' WHERE products.active = 1 AND inventory_settings.tracking_enabled = 1 AND inventory_settings.low_stock_alerts_enabled = 1 AND inventory.quantity <= inventory.minimum_quantity ORDER BY inventory.quantity ASC, products.name COLLATE NOCASE LIMIT 8",
      )
      .all();
    assert.equal(lowStock.length, 1);
    assert.equal(lowStock[0].product_id, "product");

    const recentSales = database
      .prepare(
        "SELECT sales.id, COALESCE(sales.receipt_number, sales.id) AS receipt_number, COALESCE(sales.customer_name, customers.name) AS customer_name, sales.total_cents, sales.created_at, COUNT(sale_items.id) AS item_count FROM sales LEFT JOIN customers ON customers.id = sales.customer_id LEFT JOIN sale_items ON sale_items.sale_id = sales.id WHERE sales.status = 'completed' GROUP BY sales.id ORDER BY sales.created_at DESC, sales.id DESC LIMIT 6",
      )
      .all();
    assert.equal(recentSales[0].receipt_number, "sale");
    assert.equal(recentSales[0].item_count, 1);

    const weekly = database
      .prepare(
        "WITH RECURSIVE days(day, day_index) AS (SELECT date('now', 'localtime', '-6 days'), 0 UNION ALL SELECT date(day, '+1 day'), day_index + 1 FROM days WHERE day_index < 6) SELECT days.day, COALESCE(SUM(sales.total_cents), 0) AS total_cents FROM days LEFT JOIN sales ON date(sales.created_at, 'localtime') = days.day AND sales.status = 'completed' GROUP BY days.day ORDER BY days.day",
      )
      .all();
    assert.equal(weekly.length, 7);
    assert.equal(weekly[weekly.length - 1].total_cents, 400);

    const topProducts = database
      .prepare(
        "SELECT products.id AS product_id, products.name, SUM(sale_items.quantity) AS quantity_sold FROM sale_items JOIN sales ON sales.id = sale_items.sale_id JOIN products ON products.id = sale_items.product_id WHERE sales.status = 'completed' AND datetime(sales.created_at, 'localtime') >= datetime('now', 'localtime', '-30 days') GROUP BY products.id ORDER BY quantity_sold DESC, products.name COLLATE NOCASE LIMIT 5",
      )
      .all();
    assert.equal(topProducts[0].product_id, "product");
    assert.equal(topProducts[0].quantity_sold, 1);
  } finally {
    database.close();
  }
});

test("sales reports exclude refunded sales and estimate profit only from saved costs", () => {
  const database = createDatabase();
  try {
    database
      .prepare(
        "INSERT INTO users (id, role_id, username, password_hash, display_name) VALUES (?, ?, ?, ?, ?)",
      )
      .run("admin", "role-admin", "admin", "test-hash", "Administrator");
    database
      .prepare("INSERT INTO products (id, sku, name, price_cents, cost_cents) VALUES (?, ?, ?, ?, ?)")
      .run("product", "SKU-REPORT", "Report product", 400, 150);
    const insertSale = database.prepare(
      "INSERT INTO sales (id, idempotency_key, user_id, subtotal_cents, tax_cents, total_cents) VALUES (?, ?, ?, ?, ?, ?)",
    );
    insertSale.run("sale-known", "report-known-key", "admin", 400, 0, 400);
    database
      .prepare(
        "INSERT INTO sale_items (id, sale_id, product_id, product_name, sku, quantity, unit_price_cents, unit_cost_cents, tax_cents, line_total_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run("item-known", "sale-known", "product", "Report product", "SKU-REPORT", 1, 400, 150, 0, 400);
    database
      .prepare("INSERT INTO payments (id, sale_id, method, amount_cents) VALUES (?, ?, ?, ?)")
      .run("payment-known", "sale-known", "cash", 400);
    database
      .prepare(
        "INSERT INTO sales (id, idempotency_key, user_id, status, subtotal_cents, tax_cents, total_cents) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run("sale-refunded", "report-refunded-key", "admin", "refunded", 1000, 0, 1000);
    database
      .prepare(
        "INSERT INTO sale_items (id, sale_id, product_id, product_name, sku, quantity, unit_price_cents, unit_cost_cents, tax_cents, line_total_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run("item-refunded", "sale-refunded", "product", "Report product", "SKU-REPORT", 2, 500, 150, 0, 1000);
    database
      .prepare("INSERT INTO payments (id, sale_id, method, amount_cents) VALUES (?, ?, ?, ?)")
      .run("payment-refunded", "sale-refunded", "transfer", 1000);

    const summaryQuery =
      "SELECT COALESCE(SUM(sales.total_cents), 0) AS sales_total_cents, COUNT(DISTINCT sales.id) AS transactions, COALESCE((SELECT SUM(sale_items.quantity) FROM sale_items JOIN sales AS item_sales ON item_sales.id = sale_items.sale_id WHERE item_sales.status = 'completed' AND date(item_sales.created_at, 'localtime') >= date('now', 'localtime', printf('-%d days', ?))), 0) AS units_sold, COALESCE(SUM(sales.discount_cents), 0) AS discounts_cents, COALESCE(SUM(sales.tax_cents), 0) AS taxes_cents, (SELECT COUNT(*) FROM sales AS missing_cost_sales WHERE missing_cost_sales.status = 'completed' AND date(missing_cost_sales.created_at, 'localtime') >= date('now', 'localtime', printf('-%d days', ?)) AND EXISTS (SELECT 1 FROM sale_items WHERE sale_items.sale_id = missing_cost_sales.id AND sale_items.unit_cost_cents IS NULL)) AS sales_without_cost_snapshot, CASE WHEN EXISTS (SELECT 1 FROM sales AS incomplete_sales JOIN sale_items ON sale_items.sale_id = incomplete_sales.id WHERE incomplete_sales.status = 'completed' AND date(incomplete_sales.created_at, 'localtime') >= date('now', 'localtime', printf('-%d days', ?)) AND sale_items.unit_cost_cents IS NULL) THEN NULL ELSE COALESCE((SELECT SUM(sale_items.line_total_cents - sale_items.tax_cents - CAST(ROUND(sale_items.unit_cost_cents * sale_items.quantity) AS INTEGER)) FROM sale_items JOIN sales AS profit_sales ON profit_sales.id = sale_items.sale_id WHERE profit_sales.status = 'completed' AND date(profit_sales.created_at, 'localtime') >= date('now', 'localtime', printf('-%d days', ?))), 0) END AS estimated_profit_cents FROM sales WHERE sales.status = 'completed' AND date(sales.created_at, 'localtime') >= date('now', 'localtime', printf('-%d days', ?))";
    const report = database.prepare(summaryQuery).get(6, 6, 6, 6, 6);
    assert.equal(report.sales_total_cents, 400);
    assert.equal(report.transactions, 1);
    assert.equal(report.units_sold, 1);
    assert.equal(report.sales_without_cost_snapshot, 0);
    assert.equal(report.estimated_profit_cents, 250);

    const dailySales = database
      .prepare(
        "WITH RECURSIVE days(day, day_index) AS (SELECT date('now', 'localtime', printf('-%d days', ?)), 0 UNION ALL SELECT date(day, '+1 day'), day_index + 1 FROM days WHERE day_index < ?) SELECT days.day, COALESCE(SUM(sales.total_cents), 0) AS total_cents, COUNT(sales.id) AS transactions FROM days LEFT JOIN sales ON date(sales.created_at, 'localtime') = days.day AND sales.status = 'completed' GROUP BY days.day ORDER BY days.day",
      )
      .all(6, 6);
    assert.equal(dailySales.length, 7);
    assert.equal(dailySales[6].total_cents, 400);
    const payment = database
      .prepare(
        "SELECT payments.method, SUM(payments.amount_cents) AS amount_cents, COUNT(DISTINCT sales.id) AS transactions FROM payments JOIN sales ON sales.id = payments.sale_id WHERE sales.status = 'completed' AND date(sales.created_at, 'localtime') >= date('now', 'localtime', printf('-%d days', ?)) GROUP BY payments.method ORDER BY amount_cents DESC",
      )
      .get(6);
    assert.equal(payment.method, "cash");
    assert.equal(payment.amount_cents, 400);
    const topProduct = database
      .prepare(
        "SELECT SUM(sale_items.quantity) AS quantity_sold, SUM(sale_items.line_total_cents) AS revenue_cents FROM sale_items JOIN sales ON sales.id = sale_items.sale_id WHERE sales.status = 'completed' AND date(sales.created_at, 'localtime') >= date('now', 'localtime', printf('-%d days', ?)) GROUP BY sale_items.product_id",
      )
      .get(6);
    assert.equal(topProduct.quantity_sold, 1);
    assert.equal(topProduct.revenue_cents, 400);

    insertSale.run("sale-legacy", "report-legacy-key", "admin", 300, 0, 300);
    database
      .prepare(
        "INSERT INTO sale_items (id, sale_id, product_id, product_name, sku, quantity, unit_price_cents, tax_cents, line_total_cents) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run("item-legacy", "sale-legacy", "product", "Report product", "SKU-REPORT", 1, 300, 0, 300);
    const reportWithUnknownCost = database.prepare(summaryQuery).get(6, 6, 6, 6, 6);
    assert.equal(reportWithUnknownCost.sales_without_cost_snapshot, 1);
    assert.equal(reportWithUnknownCost.estimated_profit_cents, null);
  } finally {
    database.close();
  }
});
