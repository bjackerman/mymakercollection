import { describe, test, expect, beforeEach, afterEach } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import { 
  getDatabase, 
  closeDatabase, 
  runInTransaction,
  query,
  QueryBuilder,
  batchInsert,
  batchUpdate,
  getConnectionInfo,
  getPreparedStatement,
  clearStatementCache
} from '../db';

describe('Database Initialization', () => {
  let testCounter = 0;
  let currentTestDbPath: string;

  beforeEach(() => {
    // Create unique database path for each test
    testCounter++;
    currentTestDbPath = path.join(process.cwd(), 'storage', `test-database-${testCounter}.db`);
    
    // Close any existing connection
    try {
      closeDatabase();
    } catch (e) {
      // Ignore
    }
    
    // Set test database path
    process.env.DATABASE_PATH = currentTestDbPath;
  });

  afterEach(() => {
    try {
      closeDatabase();
    } catch (e) {
      // Ignore
    }
    
    // Clean up test database files
    try {
      if (fs.existsSync(currentTestDbPath)) {
        fs.unlinkSync(currentTestDbPath);
      }
      const walPath = currentTestDbPath + '-wal';
      const shmPath = currentTestDbPath + '-shm';
      if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
      if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
    } catch (e) {
      // Ignore cleanup errors
    }
    
    delete process.env.DATABASE_PATH;
  });

  test('should create database file', () => {
    const db = getDatabase();
    expect(db).toBeDefined();
    
    // Verify database is functional by running a simple query
    const result = db.prepare('SELECT 1 as test').get() as { test: number };
    expect(result.test).toBe(1);
  });

  test('should create all required tables', () => {
    const db = getDatabase();
    
    const tables = db.prepare(`
      SELECT name FROM sqlite_master 
      WHERE type='table' 
      ORDER BY name
    `).all() as { name: string }[];
    
    const tableNames = tables.map(t => t.name);
    
    expect(tableNames).toContain('assets');
    expect(tableNames).toContain('projects');
    expect(tableNames).toContain('labels');
    expect(tableNames).toContain('project_assets');
    expect(tableNames).toContain('asset_labels');
    expect(tableNames).toContain('file_refs');
  });

  test('should create indexes for search performance', () => {
    const db = getDatabase();
    
    const indexes = db.prepare(`
      SELECT name FROM sqlite_master 
      WHERE type='index' AND name LIKE 'idx_%'
      ORDER BY name
    `).all() as { name: string }[];
    
    const indexNames = indexes.map(i => i.name);
    
    // Check for key indexes
    expect(indexNames).toContain('idx_assets_filename');
    expect(indexNames).toContain('idx_assets_category');
    expect(indexNames).toContain('idx_assets_content_hash');
    expect(indexNames).toContain('idx_project_assets_project_id');
    expect(indexNames).toContain('idx_asset_labels_asset_id');
  });

  test('should enforce foreign key constraints', () => {
    const db = getDatabase();
    
    const result = db.pragma('foreign_keys', { simple: true });
    expect(result).toBe(1); // 1 means enabled
  });

  test('should use WAL mode for better concurrency', () => {
    const db = getDatabase();
    
    const result = db.pragma('journal_mode', { simple: true });
    expect(result).toBe('wal');
  });

  test('should enforce category check constraint', () => {
    const db = getDatabase();
    
    // Try to insert an asset with invalid category
    expect(() => {
      db.prepare(`
        INSERT INTO assets (id, filename, original_name, content_hash, category, file_size, mime_type, uploaded_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run('test-id', 'test.stl', 'test.stl', 'hash123', 'invalid', 1000, 'model/stl', new Date().toISOString());
    }).toThrow();
  });

  test('should enforce unique label names', () => {
    const db = getDatabase();
    
    const now = new Date().toISOString();
    
    // Insert first label
    db.prepare(`
      INSERT INTO labels (id, name, created_at)
      VALUES (?, ?, ?)
    `).run('label-1', 'test-label', now);
    
    // Try to insert duplicate label name
    expect(() => {
      db.prepare(`
        INSERT INTO labels (id, name, created_at)
        VALUES (?, ?, ?)
      `).run('label-2', 'test-label', now);
    }).toThrow();
  });

  test('should cascade delete on project deletion', () => {
    const db = getDatabase();
    
    const now = new Date().toISOString();
    
    // Insert project
    db.prepare(`
      INSERT INTO projects (id, name, description, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run('project-1', 'Test Project', null, now, now);
    
    // Insert asset
    db.prepare(`
      INSERT INTO assets (id, filename, original_name, content_hash, category, file_size, mime_type, uploaded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run('asset-1', 'test.stl', 'test.stl', 'hash123', 'print', 1000, 'model/stl', now);
    
    // Link asset to project
    db.prepare(`
      INSERT INTO project_assets (project_id, asset_id, added_at)
      VALUES (?, ?, ?)
    `).run('project-1', 'asset-1', now);
    
    // Delete project
    db.prepare('DELETE FROM projects WHERE id = ?').run('project-1');
    
    // Check that junction record was deleted
    const junctionRecords = db.prepare('SELECT * FROM project_assets WHERE project_id = ?').all('project-1');
    expect(junctionRecords).toHaveLength(0);
    
    // Check that asset still exists
    const asset = db.prepare('SELECT * FROM assets WHERE id = ?').get('asset-1');
    expect(asset).toBeDefined();
  });
});


describe('Transaction Helpers', () => {
  let testCounter = 0;
  let currentTestDbPath: string;

  beforeEach(() => {
    testCounter++;
    currentTestDbPath = path.join(process.cwd(), 'storage', `test-transaction-${testCounter}.db`);
    closeDatabase();
    process.env.DATABASE_PATH = currentTestDbPath;
  });

  afterEach(() => {
    closeDatabase();
    try {
      if (fs.existsSync(currentTestDbPath)) fs.unlinkSync(currentTestDbPath);
      const walPath = currentTestDbPath + '-wal';
      const shmPath = currentTestDbPath + '-shm';
      if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
      if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
    } catch (e) {
      // Ignore
    }
    delete process.env.DATABASE_PATH;
  });

  test('should execute multiple operations in a transaction', () => {
    const db = getDatabase();
    const now = new Date().toISOString();

    runInTransaction((db) => {
      db.prepare(`
        INSERT INTO projects (id, name, description, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)
      `).run('project-1', 'Project 1', null, now, now);

      db.prepare(`
        INSERT INTO projects (id, name, description, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)
      `).run('project-2', 'Project 2', null, now, now);
    });

    const projects = db.prepare('SELECT * FROM projects').all();
    expect(projects).toHaveLength(2);
  });

  test('should rollback transaction on error', () => {
    const db = getDatabase();
    const now = new Date().toISOString();

    try {
      runInTransaction((db) => {
        db.prepare(`
          INSERT INTO projects (id, name, description, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?)
        `).run('project-1', 'Project 1', null, now, now);

        // This should fail due to duplicate ID
        db.prepare(`
          INSERT INTO projects (id, name, description, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?)
        `).run('project-1', 'Project 2', null, now, now);
      });
    } catch (e) {
      // Expected error
    }

    const projects = db.prepare('SELECT * FROM projects').all();
    expect(projects).toHaveLength(0);
  });

  test('should return value from transaction', () => {
    const db = getDatabase();
    const now = new Date().toISOString();

    const result = runInTransaction((db) => {
      db.prepare(`
        INSERT INTO projects (id, name, description, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)
      `).run('project-1', 'Project 1', null, now, now);

      return db.prepare('SELECT COUNT(*) as count FROM projects').get() as { count: number };
    });

    expect(result.count).toBe(1);
  });
});

describe('Query Builder', () => {
  let testCounter = 0;
  let currentTestDbPath: string;

  beforeEach(() => {
    testCounter++;
    currentTestDbPath = path.join(process.cwd(), 'storage', `test-query-${testCounter}.db`);
    closeDatabase();
    process.env.DATABASE_PATH = currentTestDbPath;

    // Insert test data
    const db = getDatabase();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO assets (id, filename, original_name, content_hash, category, file_size, mime_type, uploaded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run('asset-1', 'model1.stl', 'model1.stl', 'hash1', 'print', 1000, 'model/stl', now);

    db.prepare(`
      INSERT INTO assets (id, filename, original_name, content_hash, category, file_size, mime_type, uploaded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run('asset-2', 'design.svg', 'design.svg', 'hash2', 'laser', 2000, 'image/svg+xml', now);

    db.prepare(`
      INSERT INTO assets (id, filename, original_name, content_hash, category, file_size, mime_type, uploaded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run('asset-3', 'reference.png', 'reference.png', 'hash3', 'reference', 3000, 'image/png', now);
  });

  afterEach(() => {
    closeDatabase();
    try {
      if (fs.existsSync(currentTestDbPath)) fs.unlinkSync(currentTestDbPath);
      const walPath = currentTestDbPath + '-wal';
      const shmPath = currentTestDbPath + '-shm';
      if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
      if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
    } catch (e) {
      // Ignore
    }
    delete process.env.DATABASE_PATH;
  });

  test('should build simple SELECT query', () => {
    const builder = new QueryBuilder('assets');
    const { sql, params } = builder.build();

    expect(sql).toBe('SELECT * FROM assets');
    expect(params).toEqual([]);
  });

  test('should build query with WHERE clause', () => {
    const builder = new QueryBuilder('assets');
    builder.where('category', '=', 'print');
    const { sql, params } = builder.build();

    expect(sql).toBe('SELECT * FROM assets WHERE category = ?');
    expect(params).toEqual(['print']);
  });

  test('should build query with multiple WHERE conditions', () => {
    const builder = new QueryBuilder('assets');
    builder.where('category', '=', 'print').where('file_size', '>', 500);
    const { sql, params } = builder.build();

    expect(sql).toBe('SELECT * FROM assets WHERE category = ? AND file_size > ?');
    expect(params).toEqual(['print', 500]);
  });

  test('should build query with IN operator', () => {
    const builder = new QueryBuilder('assets');
    builder.where('category', 'IN', ['print', 'laser']);
    const { sql, params } = builder.build();

    expect(sql).toBe('SELECT * FROM assets WHERE category IN (?, ?)');
    expect(params).toEqual(['print', 'laser']);
  });

  test('should build query with ORDER BY', () => {
    const builder = new QueryBuilder('assets');
    builder.orderBy('filename', 'ASC');
    const { sql, params } = builder.build();

    expect(sql).toBe('SELECT * FROM assets ORDER BY filename ASC');
    expect(params).toEqual([]);
  });

  test('should build query with LIMIT and OFFSET', () => {
    const builder = new QueryBuilder('assets');
    builder.limit(10).offset(5);
    const { sql, params } = builder.build();

    expect(sql).toBe('SELECT * FROM assets LIMIT ? OFFSET ?');
    expect(params).toEqual([10, 5]);
  });

  test('should execute query and return results', () => {
    const results = query('assets')
      .where('category', '=', 'print')
      .execute();

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ id: 'asset-1', category: 'print' });
  });

  test('should execute query and return single result', () => {
    const result = query('assets')
      .where('id', '=', 'asset-2')
      .executeOne();

    expect(result).toMatchObject({ id: 'asset-2', category: 'laser' });
  });

  test('should support method chaining', () => {
    const results = query('assets')
      .where('file_size', '>', 1500)
      .orderBy('file_size', 'DESC')
      .limit(2)
      .execute();

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ id: 'asset-3' });
    expect(results[1]).toMatchObject({ id: 'asset-2' });
  });

  test('should handle LIKE operator', () => {
    const results = query('assets')
      .where('filename', 'LIKE', '%model%')
      .execute();

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ id: 'asset-1' });
  });

  test('should select specific fields', () => {
    const results = query('assets')
      .select(['id', 'filename'])
      .where('category', '=', 'print')
      .execute<{ id: string; filename: string }>();

    expect(results).toHaveLength(1);
    expect(results[0]).toHaveProperty('id');
    expect(results[0]).toHaveProperty('filename');
    expect(results[0]).not.toHaveProperty('category');
  });
});

describe('Batch Operations', () => {
  let testCounter = 0;
  let currentTestDbPath: string;

  beforeEach(() => {
    testCounter++;
    currentTestDbPath = path.join(process.cwd(), 'storage', `test-batch-${testCounter}.db`);
    closeDatabase();
    process.env.DATABASE_PATH = currentTestDbPath;
  });

  afterEach(() => {
    closeDatabase();
    try {
      if (fs.existsSync(currentTestDbPath)) fs.unlinkSync(currentTestDbPath);
      const walPath = currentTestDbPath + '-wal';
      const shmPath = currentTestDbPath + '-shm';
      if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
      if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
    } catch (e) {
      // Ignore
    }
    delete process.env.DATABASE_PATH;
  });

  test('should batch insert multiple records', () => {
    const db = getDatabase();
    const now = new Date().toISOString();

    const projects = [
      { id: 'project-1', name: 'Project 1', description: null, created_at: now, updated_at: now },
      { id: 'project-2', name: 'Project 2', description: 'Desc 2', created_at: now, updated_at: now },
      { id: 'project-3', name: 'Project 3', description: null, created_at: now, updated_at: now },
    ];

    batchInsert('projects', projects);

    const result = db.prepare('SELECT * FROM projects').all();
    expect(result).toHaveLength(3);
  });

  test('should handle empty batch insert', () => {
    batchInsert('projects', []);
    // Should not throw
  });

  test('should batch update multiple records', () => {
    const db = getDatabase();
    const now = new Date().toISOString();

    // Insert initial records
    batchInsert('projects', [
      { id: 'project-1', name: 'Project 1', description: null, created_at: now, updated_at: now },
      { id: 'project-2', name: 'Project 2', description: null, created_at: now, updated_at: now },
    ]);

    // Update records
    const later = new Date(Date.now() + 1000).toISOString();
    batchUpdate('projects', [
      { id: 'project-1', name: 'Updated 1', description: 'New desc', created_at: now, updated_at: later },
      { id: 'project-2', name: 'Updated 2', description: 'New desc 2', created_at: now, updated_at: later },
    ]);

    const results = db.prepare('SELECT * FROM projects ORDER BY id').all() as Array<{
      id: string;
      name: string;
      description: string | null;
    }>;

    expect(results[0].name).toBe('Updated 1');
    expect(results[0].description).toBe('New desc');
    expect(results[1].name).toBe('Updated 2');
    expect(results[1].description).toBe('New desc 2');
  });

  test('should handle empty batch update', () => {
    batchUpdate('projects', []);
    // Should not throw
  });
});

describe('Connection Management', () => {
  let testCounter = 0;
  let currentTestDbPath: string;

  beforeEach(() => {
    testCounter++;
    currentTestDbPath = path.join(process.cwd(), 'storage', `test-connection-${testCounter}.db`);
    closeDatabase();
    process.env.DATABASE_PATH = currentTestDbPath;
  });

  afterEach(() => {
    closeDatabase();
    try {
      if (fs.existsSync(currentTestDbPath)) fs.unlinkSync(currentTestDbPath);
      const walPath = currentTestDbPath + '-wal';
      const shmPath = currentTestDbPath + '-shm';
      if (fs.existsSync(walPath)) fs.unlinkSync(walPath);
      if (fs.existsSync(shmPath)) fs.unlinkSync(shmPath);
    } catch (e) {
      // Ignore
    }
    delete process.env.DATABASE_PATH;
  });

  test('should provide connection info', () => {
    const info = getConnectionInfo();
    expect(info.count).toBe(0);
    expect(info.max).toBe(1);
    expect(info.path).toBeNull();

    getDatabase();

    const infoAfter = getConnectionInfo();
    expect(infoAfter.count).toBe(1);
    expect(infoAfter.path).toBe(currentTestDbPath);
  });

  test('should cache prepared statements', () => {
    getDatabase();

    const stmt1 = getPreparedStatement('SELECT * FROM assets WHERE id = ?');
    const stmt2 = getPreparedStatement('SELECT * FROM assets WHERE id = ?');

    expect(stmt1).toBe(stmt2); // Same instance
  });

  test('should clear statement cache', () => {
    getDatabase();

    getPreparedStatement('SELECT * FROM assets WHERE id = ?');
    clearStatementCache();

    const stmt1 = getPreparedStatement('SELECT * FROM assets WHERE id = ?');
    const stmt2 = getPreparedStatement('SELECT * FROM assets WHERE id = ?');

    expect(stmt1).toBe(stmt2); // New cached instance
  });
});
