import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

// Initialize database connection
let db: Database.Database | null = null;
let currentDbPath: string | null = null;

export function getDatabase(): Database.Database {
  const dbPath = process.env.DATABASE_PATH || path.join(process.cwd(), 'storage', 'database.db');
  
  // If path changed, close existing connection
  if (db && currentDbPath !== dbPath) {
    try {
      db.close();
    } catch (e) {
      // Ignore errors
    }
    db = null;
  }
  
  if (!db) {
    // Ensure storage directory exists
    const storageDir = path.dirname(dbPath);
    if (!fs.existsSync(storageDir)) {
      fs.mkdirSync(storageDir, { recursive: true });
    }
    
    db = new Database(dbPath);
    currentDbPath = dbPath;
    db.pragma('journal_mode = WAL'); // Write-Ahead Logging for better concurrency
    db.pragma('foreign_keys = ON'); // Enable foreign key constraints
    initializeSchema(db);
  }
  return db;
}

// Initialize database schema
function initializeSchema(db: Database.Database): void {
  // Create assets table
  db.exec(`
    CREATE TABLE IF NOT EXISTS assets (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL,
      original_name TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('print', 'laser', 'reference')),
      file_size INTEGER NOT NULL,
      mime_type TEXT NOT NULL,
      uploaded_at TEXT NOT NULL
    )
  `);

  // Create projects table
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);

  // Create labels table
  db.exec(`
    CREATE TABLE IF NOT EXISTS labels (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    )
  `);

  // Create project_assets junction table
  db.exec(`
    CREATE TABLE IF NOT EXISTS project_assets (
      project_id TEXT NOT NULL,
      asset_id TEXT NOT NULL,
      added_at TEXT NOT NULL,
      PRIMARY KEY (project_id, asset_id),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
      FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE CASCADE
    )
  `);

  // Create asset_labels junction table
  db.exec(`
    CREATE TABLE IF NOT EXISTS asset_labels (
      asset_id TEXT NOT NULL,
      label_id TEXT NOT NULL,
      applied_at TEXT NOT NULL,
      PRIMARY KEY (asset_id, label_id),
      FOREIGN KEY (asset_id) REFERENCES assets(id) ON DELETE CASCADE,
      FOREIGN KEY (label_id) REFERENCES labels(id) ON DELETE CASCADE
    )
  `);

  // Create file_refs table for reference counting
  db.exec(`
    CREATE TABLE IF NOT EXISTS file_refs (
      content_hash TEXT PRIMARY KEY,
      file_path TEXT NOT NULL,
      ref_count INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    )
  `);

  // Create indexes for search performance
  createIndexes(db);
}

// Create indexes for optimized queries
function createIndexes(db: Database.Database): void {
  // Index on filename for text search
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_assets_filename 
    ON assets(filename)
  `);

  // Index on category for filtering
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_assets_category 
    ON assets(category)
  `);

  // Index on content_hash for deduplication lookups
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_assets_content_hash 
    ON assets(content_hash)
  `);

  // Index on project_assets for efficient joins
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_project_assets_project_id 
    ON project_assets(project_id)
  `);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_project_assets_asset_id 
    ON project_assets(asset_id)
  `);

  // Index on asset_labels for efficient joins
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_asset_labels_asset_id 
    ON asset_labels(asset_id)
  `);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_asset_labels_label_id 
    ON asset_labels(label_id)
  `);

  // Index on project name for search
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_projects_name 
    ON projects(name)
  `);

  // Index on label name for search
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_labels_name 
    ON labels(name)
  `);
}

// Close database connection (for cleanup)
export function closeDatabase(): void {
  if (db) {
    try {
      clearStatementCache();
      db.close();
    } catch (error) {
      // Ignore errors during close
    }
    db = null;
    currentDbPath = null;
  }
}

// Reset database instance (for testing)
export function resetDatabase(): void {
  closeDatabase();
}

// Transaction helper
export function runInTransaction<T>(fn: (db: Database.Database) => T): T {
  const database = getDatabase();
  const transaction = database.transaction(fn);
  return transaction(database);
}

// Query builder utilities

export interface WhereCondition {
  field: string;
  operator: '=' | '!=' | '>' | '<' | '>=' | '<=' | 'LIKE' | 'IN' | 'NOT IN';
  value: string | number | boolean | null | (string | number)[];
}

export interface QueryOptions {
  where?: WhereCondition[];
  orderBy?: { field: string; direction: 'ASC' | 'DESC' }[];
  limit?: number;
  offset?: number;
}

export class QueryBuilder {
  private table: string;
  private selectFields: string[] = ['*'];
  private whereConditions: WhereCondition[] = [];
  private orderByFields: { field: string; direction: 'ASC' | 'DESC' }[] = [];
  private limitValue?: number;
  private offsetValue?: number;
  private joinClauses: string[] = [];

  constructor(table: string) {
    this.table = table;
  }

  select(fields: string[]): this {
    this.selectFields = fields;
    return this;
  }

  where(field: string, operator: WhereCondition['operator'], value: WhereCondition['value']): this {
    this.whereConditions.push({ field, operator, value });
    return this;
  }

  orderBy(field: string, direction: 'ASC' | 'DESC' = 'ASC'): this {
    this.orderByFields.push({ field, direction });
    return this;
  }

  limit(limit: number): this {
    this.limitValue = limit;
    return this;
  }

  offset(offset: number): this {
    this.offsetValue = offset;
    return this;
  }

  join(joinClause: string): this {
    this.joinClauses.push(joinClause);
    return this;
  }

  build(): { sql: string; params: (string | number | boolean | null)[] } {
    let sql = `SELECT ${this.selectFields.join(', ')} FROM ${this.table}`;
    const params: (string | number | boolean | null)[] = [];

    // Add joins
    if (this.joinClauses.length > 0) {
      sql += ' ' + this.joinClauses.join(' ');
    }

    // Add WHERE clause
    if (this.whereConditions.length > 0) {
      const whereClauses = this.whereConditions.map(condition => {
        if (condition.operator === 'IN' || condition.operator === 'NOT IN') {
          const values = condition.value as (string | number)[];
          const placeholders = values.map(() => '?').join(', ');
          params.push(...values);
          return `${condition.field} ${condition.operator} (${placeholders})`;
        } else {
          params.push(condition.value as string | number | boolean | null);
          return `${condition.field} ${condition.operator} ?`;
        }
      });
      sql += ' WHERE ' + whereClauses.join(' AND ');
    }

    // Add ORDER BY clause
    if (this.orderByFields.length > 0) {
      const orderClauses = this.orderByFields.map(
        order => `${order.field} ${order.direction}`
      );
      sql += ' ORDER BY ' + orderClauses.join(', ');
    }

    // Add LIMIT clause
    if (this.limitValue !== undefined) {
      sql += ' LIMIT ?';
      params.push(this.limitValue);
    }

    // Add OFFSET clause
    if (this.offsetValue !== undefined) {
      sql += ' OFFSET ?';
      params.push(this.offsetValue);
    }

    return { sql, params };
  }

  execute<T = unknown>(): T[] {
    const { sql, params } = this.build();
    const db = getDatabase();
    return db.prepare(sql).all(...params) as T[];
  }

  executeOne<T = unknown>(): T | undefined {
    const { sql, params } = this.build();
    const db = getDatabase();
    return db.prepare(sql).get(...params) as T | undefined;
  }
}

// Helper to create a query builder
export function query(table: string): QueryBuilder {
  return new QueryBuilder(table);
}

// Prepared statement cache for better performance
const statementCache = new Map<string, Database.Statement>();

export function getPreparedStatement(sql: string): Database.Statement {
  if (!statementCache.has(sql)) {
    const db = getDatabase();
    statementCache.set(sql, db.prepare(sql));
  }
  return statementCache.get(sql)!;
}

// Clear statement cache (useful for testing or when closing database)
export function clearStatementCache(): void {
  statementCache.clear();
}

// Batch insert helper
export function batchInsert<T extends Record<string, unknown>>(
  table: string,
  records: T[]
): void {
  if (records.length === 0) return;

  const db = getDatabase();
  const keys = Object.keys(records[0]);
  const placeholders = keys.map(() => '?').join(', ');
  const sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${placeholders})`;

  const insert = db.prepare(sql);
  const insertMany = db.transaction((items: T[]) => {
    for (const item of items) {
      const values = keys.map(key => item[key]);
      insert.run(...values);
    }
  });

  insertMany(records);
}

// Batch update helper
export function batchUpdate<T extends Record<string, unknown>>(
  table: string,
  records: T[],
  idField: string = 'id'
): void {
  if (records.length === 0) return;

  const db = getDatabase();
  const keys = Object.keys(records[0]).filter(k => k !== idField);
  const setClause = keys.map(key => `${key} = ?`).join(', ');
  const sql = `UPDATE ${table} SET ${setClause} WHERE ${idField} = ?`;

  const update = db.prepare(sql);
  const updateMany = db.transaction((items: T[]) => {
    for (const item of items) {
      const values = [...keys.map(key => item[key]), item[idField]];
      update.run(...values);
    }
  });

  updateMany(records);
}

// Connection pool management (better-sqlite3 is synchronous, but we track connections)
let connectionCount = 0;
const MAX_CONNECTIONS = 1; // SQLite works best with single connection

export function getConnectionInfo(): { count: number; max: number; path: string | null } {
  return {
    count: db ? 1 : 0,
    max: MAX_CONNECTIONS,
    path: currentDbPath,
  };
}
