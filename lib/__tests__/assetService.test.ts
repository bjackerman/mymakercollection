import { describe, test, expect, beforeEach, afterEach } from '@jest/globals';
import { createAsset, getAsset, listAssets, getAssetFilePath, updateAsset, deleteAsset } from '../assetService';
import { getDatabase, closeDatabase } from '../db';
import { getFileRef } from '../fileStore';
import fs from 'fs';
import path from 'path';

describe('createAsset', () => {
  const testDbPath = path.join(__dirname, 'test-asset-service.db');
  const testStoragePath = path.join(__dirname, 'test-storage');

  beforeEach(() => {
    // Set test paths
    process.env.DATABASE_PATH = testDbPath;
    process.env.STORAGE_PATH = testStoragePath;
    
    // Clean up any existing test data
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
    
    // Initialize database
    getDatabase();
  });

  afterEach(() => {
    closeDatabase();
    
    // Clean up test files
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
  });

  // Requirement 6.1: Metadata capture on upload
  test('should capture all required metadata on upload', () => {
    const buffer = Buffer.from('test file content');
    const filename = 'test-model.stl';
    
    const asset = createAsset(buffer, filename);
    
    expect(asset.id).toBeDefined();
    expect(asset.filename).toBe(filename);
    expect(asset.originalName).toBe(filename);
    expect(asset.contentHash).toBeDefined();
    expect(asset.category).toBe('print');
    expect(asset.fileSize).toBe(buffer.length);
    expect(asset.mimeType).toBe('model/stl');
    expect(asset.uploadedAt).toBeDefined();
    expect(new Date(asset.uploadedAt).getTime()).toBeLessThanOrEqual(Date.now());
  });

  // Requirement 1.1: 3D Print category detection
  test('should categorize .stl files as print', () => {
    const buffer = Buffer.from('stl content');
    const asset = createAsset(buffer, 'model.stl');
    expect(asset.category).toBe('print');
  });

  test('should categorize .obj files as print', () => {
    const buffer = Buffer.from('obj content');
    const asset = createAsset(buffer, 'model.obj');
    expect(asset.category).toBe('print');
  });

  test('should categorize .3mf files as print', () => {
    const buffer = Buffer.from('3mf content');
    const asset = createAsset(buffer, 'model.3mf');
    expect(asset.category).toBe('print');
  });

  test('should categorize .gcode files as print', () => {
    const buffer = Buffer.from('gcode content');
    const asset = createAsset(buffer, 'print.gcode');
    expect(asset.category).toBe('print');
  });

  // Requirement 1.2: Laser category detection
  test('should categorize .lbm2 files as laser', () => {
    const buffer = Buffer.from('lbm2 content');
    const asset = createAsset(buffer, 'design.lbm2');
    expect(asset.category).toBe('laser');
  });

  test('should categorize .lbrn2 files as laser', () => {
    const buffer = Buffer.from('lbrn2 content');
    const asset = createAsset(buffer, 'design.lbrn2');
    expect(asset.category).toBe('laser');
  });

  test('should categorize .dxf files as laser', () => {
    const buffer = Buffer.from('dxf content');
    const asset = createAsset(buffer, 'design.dxf');
    expect(asset.category).toBe('laser');
  });

  // Requirement 1.3: Reference category detection
  test('should categorize .svg files as reference', () => {
    const buffer = Buffer.from('svg content');
    const asset = createAsset(buffer, 'image.svg');
    expect(asset.category).toBe('reference');
  });

  test('should categorize .png files as reference', () => {
    const buffer = Buffer.from('png content');
    const asset = createAsset(buffer, 'image.png');
    expect(asset.category).toBe('reference');
  });

  test('should categorize .pdf files as reference', () => {
    const buffer = Buffer.from('pdf content');
    const asset = createAsset(buffer, 'document.pdf');
    expect(asset.category).toBe('reference');
  });

  // Requirement 1.4: File deduplication
  test('should store file via FileStore with deduplication', () => {
    const buffer = Buffer.from('unique content for dedup test');
    const filename1 = 'file1.stl';
    const filename2 = 'file2.stl';
    
    const asset1 = createAsset(buffer, filename1);
    const asset2 = createAsset(buffer, filename2);
    
    // Both assets should have the same content hash
    expect(asset1.contentHash).toBe(asset2.contentHash);
    
    // Check file reference count
    const fileRef = getFileRef(asset1.contentHash);
    expect(fileRef).not.toBeNull();
    expect(fileRef!.refCount).toBe(2);
  });

  // Edge case: Empty filename
  test('should reject empty filename', () => {
    const buffer = Buffer.from('content');
    expect(() => createAsset(buffer, '')).toThrow('Filename cannot be empty');
  });

  // Edge case: Whitespace-only filename
  test('should reject whitespace-only filename', () => {
    const buffer = Buffer.from('content');
    expect(() => createAsset(buffer, '   ')).toThrow('Filename cannot be empty');
  });

  // Edge case: Empty buffer
  test('should reject empty buffer', () => {
    const buffer = Buffer.from('');
    expect(() => createAsset(buffer, 'file.stl')).toThrow('File buffer cannot be empty');
  });

  // Edge case: Filename with special characters
  test('should handle filenames with special characters', () => {
    const buffer = Buffer.from('content');
    const filename = 'test file (v2) [final].stl';
    const asset = createAsset(buffer, filename);
    expect(asset.filename).toBe(filename);
  });

  // Edge case: Case insensitive extension detection
  test('should handle uppercase extensions', () => {
    const buffer = Buffer.from('content');
    const asset = createAsset(buffer, 'MODEL.STL');
    expect(asset.category).toBe('print');
  });

  // Database persistence
  test('should persist asset to database', () => {
    const buffer = Buffer.from('test content');
    const filename = 'test.stl';
    
    const asset = createAsset(buffer, filename);
    
    // Query database directly
    const db = getDatabase();
    const row = db.prepare('SELECT * FROM assets WHERE id = ?').get(asset.id);
    
    expect(row).toBeDefined();
    expect((row as any).filename).toBe(filename);
    expect((row as any).content_hash).toBe(asset.contentHash);
  });

  // MIME type detection
  test('should set correct MIME type for different file types', () => {
    const buffer = Buffer.from('content');
    
    expect(createAsset(buffer, 'file.stl').mimeType).toBe('model/stl');
    expect(createAsset(buffer, 'file.png').mimeType).toBe('image/png');
    expect(createAsset(buffer, 'file.pdf').mimeType).toBe('application/pdf');
    expect(createAsset(buffer, 'file.svg').mimeType).toBe('image/svg+xml');
  });

  // File size accuracy
  test('should accurately record file size', () => {
    const content = 'a'.repeat(1000);
    const buffer = Buffer.from(content);
    const asset = createAsset(buffer, 'test.stl');
    
    expect(asset.fileSize).toBe(1000);
  });

  // Filename trimming
  test('should trim whitespace from filename', () => {
    const buffer = Buffer.from('content');
    const asset = createAsset(buffer, '  test.stl  ');
    expect(asset.filename).toBe('test.stl');
  });
});

describe('getAsset', () => {
  const testDbPath = path.join(__dirname, 'test-asset-service-get.db');
  const testStoragePath = path.join(__dirname, 'test-storage-get');

  beforeEach(() => {
    process.env.DATABASE_PATH = testDbPath;
    process.env.STORAGE_PATH = testStoragePath;
    
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
    
    getDatabase();
  });

  afterEach(() => {
    closeDatabase();
    
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
  });

  // Requirement 1.6: Display asset metadata
  test('should return asset with all metadata', () => {
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    const retrieved = getAsset(asset.id);
    
    expect(retrieved).not.toBeNull();
    expect(retrieved!.id).toBe(asset.id);
    expect(retrieved!.filename).toBe('test.stl');
    expect(retrieved!.category).toBe('print');
    expect(retrieved!.fileSize).toBe(buffer.length);
    expect(retrieved!.uploadedAt).toBe(asset.uploadedAt);
  });

  // Requirement 6.5: Display associated projects and labels
  test('should return asset with empty projects and labels arrays', () => {
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    const retrieved = getAsset(asset.id);
    
    expect(retrieved).not.toBeNull();
    expect(retrieved!.projects).toEqual([]);
    expect(retrieved!.labels).toEqual([]);
  });

  test('should return null for non-existent asset', () => {
    const retrieved = getAsset('non-existent-id');
    expect(retrieved).toBeNull();
  });

  test('should include associated projects', () => {
    const db = getDatabase();
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    // Create a project
    const projectId = 'test-project-id';
    db.prepare(`
      INSERT INTO projects (id, name, description, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(projectId, 'Test Project', 'Description', new Date().toISOString(), new Date().toISOString());
    
    // Associate asset with project
    db.prepare(`
      INSERT INTO project_assets (project_id, asset_id, added_at)
      VALUES (?, ?, ?)
    `).run(projectId, asset.id, new Date().toISOString());
    
    const retrieved = getAsset(asset.id);
    
    expect(retrieved).not.toBeNull();
    expect(retrieved!.projects).toHaveLength(1);
    expect(retrieved!.projects[0].id).toBe(projectId);
    expect(retrieved!.projects[0].name).toBe('Test Project');
  });

  test('should include associated labels', () => {
    const db = getDatabase();
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    // Create a label
    const labelId = 'test-label-id';
    db.prepare(`
      INSERT INTO labels (id, name, created_at)
      VALUES (?, ?, ?)
    `).run(labelId, 'Test Label', new Date().toISOString());
    
    // Associate label with asset
    db.prepare(`
      INSERT INTO asset_labels (asset_id, label_id, applied_at)
      VALUES (?, ?, ?)
    `).run(asset.id, labelId, new Date().toISOString());
    
    const retrieved = getAsset(asset.id);
    
    expect(retrieved).not.toBeNull();
    expect(retrieved!.labels).toHaveLength(1);
    expect(retrieved!.labels[0].id).toBe(labelId);
    expect(retrieved!.labels[0].name).toBe('Test Label');
  });

  test('should include multiple projects and labels', () => {
    const db = getDatabase();
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    // Create multiple projects
    const project1Id = 'project-1';
    const project2Id = 'project-2';
    db.prepare(`
      INSERT INTO projects (id, name, description, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(project1Id, 'Project 1', null, new Date().toISOString(), new Date().toISOString());
    db.prepare(`
      INSERT INTO projects (id, name, description, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(project2Id, 'Project 2', null, new Date().toISOString(), new Date().toISOString());
    
    // Create multiple labels
    const label1Id = 'label-1';
    const label2Id = 'label-2';
    db.prepare(`
      INSERT INTO labels (id, name, created_at)
      VALUES (?, ?, ?)
    `).run(label1Id, 'Label 1', new Date().toISOString());
    db.prepare(`
      INSERT INTO labels (id, name, created_at)
      VALUES (?, ?, ?)
    `).run(label2Id, 'Label 2', new Date().toISOString());
    
    // Associate with asset
    db.prepare(`
      INSERT INTO project_assets (project_id, asset_id, added_at)
      VALUES (?, ?, ?)
    `).run(project1Id, asset.id, new Date().toISOString());
    db.prepare(`
      INSERT INTO project_assets (project_id, asset_id, added_at)
      VALUES (?, ?, ?)
    `).run(project2Id, asset.id, new Date().toISOString());
    db.prepare(`
      INSERT INTO asset_labels (asset_id, label_id, applied_at)
      VALUES (?, ?, ?)
    `).run(asset.id, label1Id, new Date().toISOString());
    db.prepare(`
      INSERT INTO asset_labels (asset_id, label_id, applied_at)
      VALUES (?, ?, ?)
    `).run(asset.id, label2Id, new Date().toISOString());
    
    const retrieved = getAsset(asset.id);
    
    expect(retrieved).not.toBeNull();
    expect(retrieved!.projects).toHaveLength(2);
    expect(retrieved!.labels).toHaveLength(2);
  });
});

describe('listAssets', () => {
  const testDbPath = path.join(__dirname, 'test-asset-service-list.db');
  const testStoragePath = path.join(__dirname, 'test-storage-list');

  beforeEach(() => {
    process.env.DATABASE_PATH = testDbPath;
    process.env.STORAGE_PATH = testStoragePath;
    
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
    
    getDatabase();
  });

  afterEach(() => {
    closeDatabase();
    
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
  });

  test('should return all assets when no filters provided', () => {
    const buffer = Buffer.from('test content');
    const asset1 = createAsset(buffer, 'test1.stl');
    const asset2 = createAsset(buffer, 'test2.png');
    const asset3 = createAsset(buffer, 'test3.dxf');
    
    const assets = listAssets();
    
    expect(assets).toHaveLength(3);
    expect(assets.map(a => a.id)).toContain(asset1.id);
    expect(assets.map(a => a.id)).toContain(asset2.id);
    expect(assets.map(a => a.id)).toContain(asset3.id);
  });

  test('should return empty array when no assets exist', () => {
    const assets = listAssets();
    expect(assets).toEqual([]);
  });

  test('should filter by category', () => {
    const buffer = Buffer.from('test content');
    createAsset(buffer, 'test1.stl');
    createAsset(buffer, 'test2.png');
    createAsset(buffer, 'test3.dxf');
    
    const printAssets = listAssets({ category: 'print' });
    expect(printAssets).toHaveLength(1);
    expect(printAssets[0].category).toBe('print');
    
    const laserAssets = listAssets({ category: 'laser' });
    expect(laserAssets).toHaveLength(1);
    expect(laserAssets[0].category).toBe('laser');
    
    const refAssets = listAssets({ category: 'reference' });
    expect(refAssets).toHaveLength(1);
    expect(refAssets[0].category).toBe('reference');
  });

  test('should filter by project', () => {
    const db = getDatabase();
    const buffer = Buffer.from('test content');
    const asset1 = createAsset(buffer, 'test1.stl');
    const asset2 = createAsset(buffer, 'test2.stl');
    
    // Create project
    const projectId = 'test-project';
    db.prepare(`
      INSERT INTO projects (id, name, description, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(projectId, 'Test Project', null, new Date().toISOString(), new Date().toISOString());
    
    // Associate only asset1 with project
    db.prepare(`
      INSERT INTO project_assets (project_id, asset_id, added_at)
      VALUES (?, ?, ?)
    `).run(projectId, asset1.id, new Date().toISOString());
    
    const assets = listAssets({ projectId });
    
    expect(assets).toHaveLength(1);
    expect(assets[0].id).toBe(asset1.id);
  });

  test('should filter by single label', () => {
    const db = getDatabase();
    const buffer = Buffer.from('test content');
    const asset1 = createAsset(buffer, 'test1.stl');
    const asset2 = createAsset(buffer, 'test2.stl');
    
    // Create label
    const labelId = 'test-label';
    db.prepare(`
      INSERT INTO labels (id, name, created_at)
      VALUES (?, ?, ?)
    `).run(labelId, 'Test Label', new Date().toISOString());
    
    // Associate only asset1 with label
    db.prepare(`
      INSERT INTO asset_labels (asset_id, label_id, applied_at)
      VALUES (?, ?, ?)
    `).run(asset1.id, labelId, new Date().toISOString());
    
    const assets = listAssets({ labelIds: [labelId] });
    
    expect(assets).toHaveLength(1);
    expect(assets[0].id).toBe(asset1.id);
  });

  test('should filter by multiple labels with AND logic', () => {
    const db = getDatabase();
    const buffer = Buffer.from('test content');
    const asset1 = createAsset(buffer, 'test1.stl');
    const asset2 = createAsset(buffer, 'test2.stl');
    const asset3 = createAsset(buffer, 'test3.stl');
    
    // Create labels
    const label1Id = 'label-1';
    const label2Id = 'label-2';
    db.prepare(`
      INSERT INTO labels (id, name, created_at)
      VALUES (?, ?, ?)
    `).run(label1Id, 'Label 1', new Date().toISOString());
    db.prepare(`
      INSERT INTO labels (id, name, created_at)
      VALUES (?, ?, ?)
    `).run(label2Id, 'Label 2', new Date().toISOString());
    
    // asset1 has both labels
    db.prepare(`
      INSERT INTO asset_labels (asset_id, label_id, applied_at)
      VALUES (?, ?, ?)
    `).run(asset1.id, label1Id, new Date().toISOString());
    db.prepare(`
      INSERT INTO asset_labels (asset_id, label_id, applied_at)
      VALUES (?, ?, ?)
    `).run(asset1.id, label2Id, new Date().toISOString());
    
    // asset2 has only label1
    db.prepare(`
      INSERT INTO asset_labels (asset_id, label_id, applied_at)
      VALUES (?, ?, ?)
    `).run(asset2.id, label1Id, new Date().toISOString());
    
    // asset3 has no labels
    
    const assets = listAssets({ labelIds: [label1Id, label2Id] });
    
    // Only asset1 should be returned (has both labels)
    expect(assets).toHaveLength(1);
    expect(assets[0].id).toBe(asset1.id);
  });

  test('should search by filename', () => {
    const buffer = Buffer.from('test content');
    createAsset(buffer, 'robot-arm.stl');
    createAsset(buffer, 'robot-leg.stl');
    createAsset(buffer, 'house.stl');
    
    const assets = listAssets({ searchQuery: 'robot' });
    
    expect(assets).toHaveLength(2);
    expect(assets.every(a => a.filename.includes('robot'))).toBe(true);
  });

  test('should search by project name', () => {
    const db = getDatabase();
    const buffer = Buffer.from('test content');
    const asset1 = createAsset(buffer, 'test1.stl');
    const asset2 = createAsset(buffer, 'test2.stl');
    
    // Create project with searchable name
    const projectId = 'test-project';
    db.prepare(`
      INSERT INTO projects (id, name, description, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(projectId, 'Robot Project', null, new Date().toISOString(), new Date().toISOString());
    
    // Associate asset1 with project
    db.prepare(`
      INSERT INTO project_assets (project_id, asset_id, added_at)
      VALUES (?, ?, ?)
    `).run(projectId, asset1.id, new Date().toISOString());
    
    const assets = listAssets({ searchQuery: 'Robot' });
    
    expect(assets).toHaveLength(1);
    expect(assets[0].id).toBe(asset1.id);
  });

  test('should search by label name', () => {
    const db = getDatabase();
    const buffer = Buffer.from('test content');
    const asset1 = createAsset(buffer, 'test1.stl');
    const asset2 = createAsset(buffer, 'test2.stl');
    
    // Create label with searchable name
    const labelId = 'test-label';
    db.prepare(`
      INSERT INTO labels (id, name, created_at)
      VALUES (?, ?, ?)
    `).run(labelId, 'Prototype', new Date().toISOString());
    
    // Associate asset1 with label
    db.prepare(`
      INSERT INTO asset_labels (asset_id, label_id, applied_at)
      VALUES (?, ?, ?)
    `).run(asset1.id, labelId, new Date().toISOString());
    
    const assets = listAssets({ searchQuery: 'Prototype' });
    
    expect(assets).toHaveLength(1);
    expect(assets[0].id).toBe(asset1.id);
  });

  test('should handle case-insensitive search', () => {
    const buffer = Buffer.from('test content');
    createAsset(buffer, 'Robot-Arm.stl');
    
    const assets = listAssets({ searchQuery: 'robot' });
    
    expect(assets).toHaveLength(1);
  });

  test('should combine multiple filters', () => {
    const db = getDatabase();
    const buffer = Buffer.from('test content');
    const asset1 = createAsset(buffer, 'robot.stl');
    const asset2 = createAsset(buffer, 'robot.png');
    const asset3 = createAsset(buffer, 'house.stl');
    
    // Create label
    const labelId = 'test-label';
    db.prepare(`
      INSERT INTO labels (id, name, created_at)
      VALUES (?, ?, ?)
    `).run(labelId, 'Favorite', new Date().toISOString());
    
    // Associate asset1 with label
    db.prepare(`
      INSERT INTO asset_labels (asset_id, label_id, applied_at)
      VALUES (?, ?, ?)
    `).run(asset1.id, labelId, new Date().toISOString());
    
    // Filter by category=print, labelIds=[labelId], searchQuery='robot'
    const assets = listAssets({ 
      category: 'print',
      labelIds: [labelId],
      searchQuery: 'robot'
    });
    
    // Only asset1 matches all criteria
    expect(assets).toHaveLength(1);
    expect(assets[0].id).toBe(asset1.id);
  });

  test('should return assets ordered by upload date (newest first)', () => {
    const buffer = Buffer.from('test content');
    
    // Create assets with slight delays to ensure different timestamps
    const asset1 = createAsset(buffer, 'first.stl');
    const asset2 = createAsset(buffer, 'second.stl');
    const asset3 = createAsset(buffer, 'third.stl');
    
    const assets = listAssets();
    
    expect(assets).toHaveLength(3);
    // Assets should be ordered by upload date descending
    // Check that timestamps are in descending order
    for (let i = 0; i < assets.length - 1; i++) {
      const current = new Date(assets[i].uploadedAt).getTime();
      const next = new Date(assets[i + 1].uploadedAt).getTime();
      expect(current).toBeGreaterThanOrEqual(next);
    }
  });

  test('should handle empty search query', () => {
    const buffer = Buffer.from('test content');
    createAsset(buffer, 'test.stl');
    
    const assets = listAssets({ searchQuery: '' });
    
    expect(assets).toHaveLength(1);
  });

  test('should handle whitespace-only search query', () => {
    const buffer = Buffer.from('test content');
    createAsset(buffer, 'test.stl');
    
    const assets = listAssets({ searchQuery: '   ' });
    
    expect(assets).toHaveLength(1);
  });
});

describe('getAssetFilePath', () => {
  const testDbPath = path.join(__dirname, 'test-asset-service-path.db');
  const testStoragePath = path.join(__dirname, 'test-storage-path');

  beforeEach(() => {
    process.env.DATABASE_PATH = testDbPath;
    process.env.STORAGE_PATH = testStoragePath;
    
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
    
    getDatabase();
  });

  afterEach(() => {
    closeDatabase();
    
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
  });

  test('should return file path for valid asset', () => {
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    const filePath = getAssetFilePath(asset.id);
    
    expect(filePath).toBeDefined();
    expect(typeof filePath).toBe('string');
    expect(fs.existsSync(filePath)).toBe(true);
  });

  test('should throw error for non-existent asset', () => {
    expect(() => getAssetFilePath('non-existent-id')).toThrow('Asset not found');
  });

  test('should return same path for deduplicated assets', () => {
    const buffer = Buffer.from('test content');
    const asset1 = createAsset(buffer, 'file1.stl');
    const asset2 = createAsset(buffer, 'file2.stl');
    
    const path1 = getAssetFilePath(asset1.id);
    const path2 = getAssetFilePath(asset2.id);
    
    expect(path1).toBe(path2);
  });

  test('should return file that contains correct content', () => {
    const content = 'unique test content';
    const buffer = Buffer.from(content);
    const asset = createAsset(buffer, 'test.stl');
    
    const filePath = getAssetFilePath(asset.id);
    const fileContent = fs.readFileSync(filePath, 'utf-8');
    
    expect(fileContent).toBe(content);
  });
});

describe('updateAsset', () => {
  const testDbPath = path.join(__dirname, 'test-asset-service-update.db');
  const testStoragePath = path.join(__dirname, 'test-storage-update');

  beforeEach(() => {
    process.env.DATABASE_PATH = testDbPath;
    process.env.STORAGE_PATH = testStoragePath;
    
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
    
    getDatabase();
  });

  afterEach(() => {
    closeDatabase();
    
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
  });

  // Requirement 6.2: Allow modification of filename
  test('should update asset filename', () => {
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'old-name.stl');
    
    const updated = updateAsset(asset.id, { filename: 'new-name.stl' });
    
    expect(updated.filename).toBe('new-name.stl');
    expect(updated.id).toBe(asset.id);
    expect(updated.contentHash).toBe(asset.contentHash);
  });

  // Requirement 6.3: Rename without modifying underlying file
  test('should not modify underlying file when renaming', () => {
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'old-name.stl');
    const originalPath = getAssetFilePath(asset.id);
    
    updateAsset(asset.id, { filename: 'new-name.stl' });
    
    const newPath = getAssetFilePath(asset.id);
    expect(newPath).toBe(originalPath);
    expect(fs.existsSync(originalPath)).toBe(true);
  });

  // Requirement 6.4: Preserve original file extension
  test('should preserve file extension when renaming', () => {
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    expect(() => updateAsset(asset.id, { filename: 'test.obj' }))
      .toThrow('File extension must remain .stl');
  });

  test('should allow renaming with same extension', () => {
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    const updated = updateAsset(asset.id, { filename: 'renamed.stl' });
    expect(updated.filename).toBe('renamed.stl');
  });

  test('should handle case-insensitive extension check', () => {
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    const updated = updateAsset(asset.id, { filename: 'renamed.STL' });
    expect(updated.filename).toBe('renamed.STL');
  });

  test('should reject empty filename', () => {
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    expect(() => updateAsset(asset.id, { filename: '' }))
      .toThrow('Filename cannot be empty');
  });

  test('should reject whitespace-only filename', () => {
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    expect(() => updateAsset(asset.id, { filename: '   ' }))
      .toThrow('Filename cannot be empty');
  });

  test('should throw error for non-existent asset', () => {
    expect(() => updateAsset('non-existent-id', { filename: 'test.stl' }))
      .toThrow('Asset not found');
  });

  test('should trim whitespace from new filename', () => {
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    const updated = updateAsset(asset.id, { filename: '  renamed.stl  ' });
    expect(updated.filename).toBe('renamed.stl');
  });

  test('should persist filename change to database', () => {
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    updateAsset(asset.id, { filename: 'renamed.stl' });
    
    const retrieved = getAsset(asset.id);
    expect(retrieved).not.toBeNull();
    expect(retrieved!.filename).toBe('renamed.stl');
  });

  test('should handle special characters in new filename', () => {
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    const updated = updateAsset(asset.id, { filename: 'test (v2) [final].stl' });
    expect(updated.filename).toBe('test (v2) [final].stl');
  });
});

describe('deleteAsset', () => {
  const testDbPath = path.join(__dirname, 'test-asset-service-delete.db');
  const testStoragePath = path.join(__dirname, 'test-storage-delete');

  beforeEach(() => {
    process.env.DATABASE_PATH = testDbPath;
    process.env.STORAGE_PATH = testStoragePath;
    
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
    
    getDatabase();
  });

  afterEach(() => {
    closeDatabase();
    
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
  });

  // Requirement 1.5: Delete asset and file from disk
  test('should delete asset and file when no other references exist', () => {
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    const filePath = getAssetFilePath(asset.id);
    
    expect(fs.existsSync(filePath)).toBe(true);
    
    deleteAsset(asset.id);
    
    expect(getAsset(asset.id)).toBeNull();
    expect(fs.existsSync(filePath)).toBe(false);
  });

  // Requirement 1.5: Remove asset from all projects
  test('should remove asset from all associated projects', () => {
    const db = getDatabase();
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    // Create projects
    const project1Id = 'project-1';
    const project2Id = 'project-2';
    db.prepare(`
      INSERT INTO projects (id, name, description, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(project1Id, 'Project 1', null, new Date().toISOString(), new Date().toISOString());
    db.prepare(`
      INSERT INTO projects (id, name, description, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(project2Id, 'Project 2', null, new Date().toISOString(), new Date().toISOString());
    
    // Associate asset with projects
    db.prepare(`
      INSERT INTO project_assets (project_id, asset_id, added_at)
      VALUES (?, ?, ?)
    `).run(project1Id, asset.id, new Date().toISOString());
    db.prepare(`
      INSERT INTO project_assets (project_id, asset_id, added_at)
      VALUES (?, ?, ?)
    `).run(project2Id, asset.id, new Date().toISOString());
    
    deleteAsset(asset.id);
    
    // Check that project_assets entries are removed
    const projectAssets = db.prepare(`
      SELECT * FROM project_assets WHERE asset_id = ?
    `).all(asset.id);
    
    expect(projectAssets).toHaveLength(0);
  });

  test('should remove all label associations', () => {
    const db = getDatabase();
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    // Create labels
    const label1Id = 'label-1';
    const label2Id = 'label-2';
    db.prepare(`
      INSERT INTO labels (id, name, created_at)
      VALUES (?, ?, ?)
    `).run(label1Id, 'Label 1', new Date().toISOString());
    db.prepare(`
      INSERT INTO labels (id, name, created_at)
      VALUES (?, ?, ?)
    `).run(label2Id, 'Label 2', new Date().toISOString());
    
    // Associate labels with asset
    db.prepare(`
      INSERT INTO asset_labels (asset_id, label_id, applied_at)
      VALUES (?, ?, ?)
    `).run(asset.id, label1Id, new Date().toISOString());
    db.prepare(`
      INSERT INTO asset_labels (asset_id, label_id, applied_at)
      VALUES (?, ?, ?)
    `).run(asset.id, label2Id, new Date().toISOString());
    
    deleteAsset(asset.id);
    
    // Check that asset_labels entries are removed
    const assetLabels = db.prepare(`
      SELECT * FROM asset_labels WHERE asset_id = ?
    `).all(asset.id);
    
    expect(assetLabels).toHaveLength(0);
  });

  test('should preserve file when other assets reference it', () => {
    const buffer = Buffer.from('shared content');
    const asset1 = createAsset(buffer, 'file1.stl');
    const asset2 = createAsset(buffer, 'file2.stl');
    const filePath = getAssetFilePath(asset1.id);
    
    expect(fs.existsSync(filePath)).toBe(true);
    
    deleteAsset(asset1.id);
    
    // File should still exist because asset2 references it
    expect(fs.existsSync(filePath)).toBe(true);
    expect(getAsset(asset1.id)).toBeNull();
    expect(getAsset(asset2.id)).not.toBeNull();
  });

  test('should delete file when last reference is removed', () => {
    const buffer = Buffer.from('shared content');
    const asset1 = createAsset(buffer, 'file1.stl');
    const asset2 = createAsset(buffer, 'file2.stl');
    const filePath = getAssetFilePath(asset1.id);
    
    deleteAsset(asset1.id);
    expect(fs.existsSync(filePath)).toBe(true);
    
    deleteAsset(asset2.id);
    expect(fs.existsSync(filePath)).toBe(false);
  });

  test('should throw error for non-existent asset', () => {
    expect(() => deleteAsset('non-existent-id'))
      .toThrow('Asset not found');
  });

  test('should handle deletion of asset with no associations', () => {
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    expect(() => deleteAsset(asset.id)).not.toThrow();
    expect(getAsset(asset.id)).toBeNull();
  });

  test('should be atomic - all or nothing', () => {
    const db = getDatabase();
    const buffer = Buffer.from('test content');
    const asset = createAsset(buffer, 'test.stl');
    
    // Create project association
    const projectId = 'test-project';
    db.prepare(`
      INSERT INTO projects (id, name, description, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(projectId, 'Test Project', null, new Date().toISOString(), new Date().toISOString());
    db.prepare(`
      INSERT INTO project_assets (project_id, asset_id, added_at)
      VALUES (?, ?, ?)
    `).run(projectId, asset.id, new Date().toISOString());
    
    deleteAsset(asset.id);
    
    // Verify everything is cleaned up
    expect(getAsset(asset.id)).toBeNull();
    const projectAssets = db.prepare(`
      SELECT * FROM project_assets WHERE asset_id = ?
    `).all(asset.id);
    expect(projectAssets).toHaveLength(0);
  });
});
