const Database = require("better-sqlite3");
const { DB_PATH } = require("../config");

const db = new Database(DB_PATH);

// المفاتيح الأجنبية مقفولة افتراضيًا في SQLite
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

function addColumnIfMissing(table, column, definition) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all();
    const exists = columns.some(col => col.name === column);

    if (!exists) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    }
}

db.exec(`
    CREATE TABLE IF NOT EXISTS inspection_batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        status TEXT NOT NULL DEFAULT 'open',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        closed_at DATETIME
    )
`);

// TODO: طابقي اسم عمود الخط مع المخطط المشترك (اسألي نور الدين)
addColumnIfMissing("inspection_batches", "line", "TEXT");

db.exec(`
    CREATE TABLE IF NOT EXISTS inspections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        product TEXT NOT NULL,
        status TEXT NOT NULL,
        confidence REAL NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
`);

addColumnIfMissing("inspections", "size_category", "TEXT");
addColumnIfMissing("inspections", "needs_review", "INTEGER DEFAULT 0");
addColumnIfMissing("inspections", "model_version", "TEXT");
addColumnIfMissing("inspections", "image_url", "TEXT");
addColumnIfMissing(
    "inspections",
    "batch_id",
    "INTEGER REFERENCES inspection_batches(id)"
);
addColumnIfMissing("inspections", "line", "TEXT");
// مفتاح منع التكرار لاستيراد الفيديو: video:<job_id>:<fruit_id>
addColumnIfMissing("inspections", "source_key", "TEXT");

db.exec(`
    CREATE TABLE IF NOT EXISTS alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        inspection_id INTEGER NOT NULL UNIQUE,
        message TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (inspection_id) REFERENCES inspections(id)
    )
`);

// الفهارس (القيم NULL في الفهرس الفريد مسموحة ومتعددة في SQLite)
db.exec(`
    CREATE INDEX IF NOT EXISTS idx_inspections_batch
        ON inspections(batch_id);
    CREATE INDEX IF NOT EXISTS idx_inspections_created
        ON inspections(created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_inspections_source_key
        ON inspections(source_key);
    CREATE INDEX IF NOT EXISTS idx_batches_status_line
        ON inspection_batches(status, line);
`);

module.exports = db;
