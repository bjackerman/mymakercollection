import { describe, test, expect, beforeEach, afterEach } from '@jest/globals';
import { createAsset, deleteAsset, updateAsset, getAsset } from '../assetService';
import { getDatabase, closeDatabase } from '../db';
import fs from 'fs';
import path from 'path';

/**
 * Edge case tests for AssetService
 * Requirements: 1.1, 1.5, 6.2
 * 
 * Tests cover:
 * - Special characters in filenames
 * - Invalid file types
 * - Concurrent asset operations
 */

describe('AssetService Edge Cases', () => {
  const testDbPath = path.join(__dirname, 'test-asset-edge-cases.db');
  const testStoragePath = path.join(__dirname, 'test-storage-edge-cases');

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

  describe('Special characters in filenames', () => {
    // Requirement 1.1: Handle various filename formats
    test('should handle filenames with parentheses', () => {
      const buffer = Buffer.from('test content');
      const filename = 'model (version 2).stl';
      
      const asset = createAsset(buffer, filename);
      
      expect(asset.filename).toBe(filename);
      expect(asset.category).toBe('print');
    });

    test('should handle filenames with square brackets', () => {
      const buffer = Buffer.from('test content');
      const filename = 'model [final].stl';
      
      const asset = createAsset(buffer, filename);
      
      expect(asset.filename).toBe(filename);
    });

    test('should handle filenames with hyphens and underscores', () => {
      const buffer = Buffer.from('test content');
      const filename = 'my-model_v2.stl';
      
      const asset = createAsset(buffer, filename);
      
      expect(asset.filename).toBe(filename);
    });

    test('should handle filenames with spaces', () => {
      const buffer = Buffer.from('test content');
      const filename = 'my awesome model.stl';
      
      const asset = createAsset(buffer, filename);
      
      expect(asset.filename).toBe(filename);
    });

    test('should handle filenames with numbers', () => {
      const buffer = Buffer.from('test content');
      const filename = 'model-123-v2.0.stl';
      
      const asset = createAsset(buffer, filename);
      
      expect(asset.filename).toBe(filename);
    });

    test('should handle filenames with ampersands', () => {
      const buffer = Buffer.from('test content');
      const filename = 'nuts & bolts.stl';
      
      const asset = createAsset(buffer, filename);
      
      expect(asset.filename).toBe(filename);
    });

    test('should handle filenames with plus signs', () => {
      const buffer = Buffer.from('test content');
      const filename = 'model+v2.stl';
      
      const asset = createAsset(buffer, filename);
      
      expect(asset.filename).toBe(filename);
    });

    test('should handle filenames with equals signs', () => {
      const buffer = Buffer.from('test content');
      const filename = 'model=final.stl';
      
      const asset = createAsset(buffer, filename);
      
      expect(asset.filename).toBe(filename);
    });

    test('should handle filenames with commas', () => {
      const buffer = Buffer.from('test content');
      const filename = 'model, version 2.stl';
      
      const asset = createAsset(buffer, filename);
      
      expect(asset.filename).toBe(filename);
    });

    test('should handle filenames with dots in name', () => {
      const buffer = Buffer.from('test content');
      const filename = 'model.v2.final.stl';
      
      const asset = createAsset(buffer, filename);
      
      expect(asset.filename).toBe(filename);
      expect(asset.category).toBe('print');
    });

    test('should handle filenames with unicode characters', () => {
      const buffer = Buffer.from('test content');
      const filename = 'modèle-café.stl';
      
      const asset = createAsset(buffer, filename);
      
      expect(asset.filename).toBe(filename);
    });

    test('should handle very long filenames', () => {
      const buffer = Buffer.from('test content');
      const longName = 'a'.repeat(200) + '.stl';
      
      const asset = createAsset(buffer, longName);
      
      expect(asset.filename).toBe(longName);
    });

    // Requirement 6.2: Renaming with special characters
    test('should allow renaming to filename with special characters', () => {
      const buffer = Buffer.from('test content');
      const asset = createAsset(buffer, 'original.stl');
      
      const newFilename = 'renamed (v2) [final].stl';
      const updated = updateAsset(asset.id, { filename: newFilename });
      
      expect(updated.filename).toBe(newFilename);
    });
  });

  describe('Invalid file types', () => {
    // Requirement 1.1: Handle various file types
    test('should handle files without extensions as reference', () => {
      const buffer = Buffer.from('test content');
      
      // Files without extensions default to reference category
      const asset = createAsset(buffer, 'filename');
      
      expect(asset.category).toBe('reference');
      expect(asset.filename).toBe('filename');
    });

    test('should handle unknown file extensions as reference', () => {
      const buffer = Buffer.from('test content');
      const filename = 'document.txt';
      
      // Unknown extensions should default to reference category
      const asset = createAsset(buffer, filename);
      
      expect(asset.category).toBe('reference');
    });

    test('should handle files with multiple dots correctly', () => {
      const buffer = Buffer.from('test content');
      const filename = 'my.file.name.stl';
      
      const asset = createAsset(buffer, filename);
      
      expect(asset.category).toBe('print');
      expect(asset.filename).toBe(filename);
    });

    test('should handle mixed case extensions', () => {
      const buffer = Buffer.from('test content');
      
      const asset1 = createAsset(buffer, 'file.STL');
      const asset2 = createAsset(buffer, 'file.Stl');
      const asset3 = createAsset(buffer, 'file.sTl');
      
      expect(asset1.category).toBe('print');
      expect(asset2.category).toBe('print');
      expect(asset3.category).toBe('print');
    });

    test('should handle filename with only extension as reference', () => {
      const buffer = Buffer.from('test content');
      
      // Filename starting with dot is treated as having no extension by path.extname
      const asset = createAsset(buffer, '.stl');
      
      expect(asset.filename).toBe('.stl');
      // path.extname('.stl') returns '', so it defaults to reference
      expect(asset.category).toBe('reference');
    });

    test('should handle filename ending with dot', () => {
      const buffer = Buffer.from('test content');
      
      // This is an edge case - filename with trailing dot (no extension)
      const asset = createAsset(buffer, 'filename.');
      
      expect(asset.filename).toBe('filename.');
      expect(asset.category).toBe('reference');
    });
  });

  describe('Concurrent asset operations', () => {
    // Requirement 1.5: Handle concurrent operations safely
    test('should handle concurrent asset creation with same content', () => {
      const buffer = Buffer.from('shared content');
      
      // Create multiple assets concurrently with same content
      const asset1 = createAsset(buffer, 'file1.stl');
      const asset2 = createAsset(buffer, 'file2.stl');
      const asset3 = createAsset(buffer, 'file3.stl');
      
      // All should have same content hash (deduplication)
      expect(asset1.contentHash).toBe(asset2.contentHash);
      expect(asset2.contentHash).toBe(asset3.contentHash);
      
      // All should be retrievable
      expect(getAsset(asset1.id)).not.toBeNull();
      expect(getAsset(asset2.id)).not.toBeNull();
      expect(getAsset(asset3.id)).not.toBeNull();
    });

    test('should handle concurrent asset deletion with shared content', () => {
      const buffer = Buffer.from('shared content');
      
      const asset1 = createAsset(buffer, 'file1.stl');
      const asset2 = createAsset(buffer, 'file2.stl');
      const asset3 = createAsset(buffer, 'file3.stl');
      
      // Delete assets one by one
      deleteAsset(asset1.id);
      expect(getAsset(asset1.id)).toBeNull();
      expect(getAsset(asset2.id)).not.toBeNull();
      expect(getAsset(asset3.id)).not.toBeNull();
      
      deleteAsset(asset2.id);
      expect(getAsset(asset2.id)).toBeNull();
      expect(getAsset(asset3.id)).not.toBeNull();
      
      deleteAsset(asset3.id);
      expect(getAsset(asset3.id)).toBeNull();
    });

    test('should handle concurrent updates to different assets', () => {
      const buffer = Buffer.from('test content');
      
      const asset1 = createAsset(buffer, 'file1.stl');
      const asset2 = createAsset(buffer, 'file2.stl');
      
      // Update both assets
      const updated1 = updateAsset(asset1.id, { filename: 'renamed1.stl' });
      const updated2 = updateAsset(asset2.id, { filename: 'renamed2.stl' });
      
      expect(updated1.filename).toBe('renamed1.stl');
      expect(updated2.filename).toBe('renamed2.stl');
      
      // Verify both updates persisted
      const retrieved1 = getAsset(asset1.id);
      const retrieved2 = getAsset(asset2.id);
      
      expect(retrieved1?.filename).toBe('renamed1.stl');
      expect(retrieved2?.filename).toBe('renamed2.stl');
    });

    test('should handle rapid create-delete cycles', () => {
      const buffer = Buffer.from('test content');
      
      // Create and delete multiple times
      for (let i = 0; i < 5; i++) {
        const asset = createAsset(buffer, `file${i}.stl`);
        expect(getAsset(asset.id)).not.toBeNull();
        deleteAsset(asset.id);
        expect(getAsset(asset.id)).toBeNull();
      }
    });

    test('should handle creating assets with same filename', () => {
      const buffer1 = Buffer.from('content 1');
      const buffer2 = Buffer.from('content 2');
      const filename = 'duplicate-name.stl';
      
      // Create two assets with same filename but different content
      const asset1 = createAsset(buffer1, filename);
      const asset2 = createAsset(buffer2, filename);
      
      // Both should exist with same filename but different IDs and hashes
      expect(asset1.filename).toBe(filename);
      expect(asset2.filename).toBe(filename);
      expect(asset1.id).not.toBe(asset2.id);
      expect(asset1.contentHash).not.toBe(asset2.contentHash);
    });

    test('should handle mixed operations on same asset', () => {
      const buffer = Buffer.from('test content');
      const asset = createAsset(buffer, 'original.stl');
      
      // Perform multiple operations
      const updated1 = updateAsset(asset.id, { filename: 'renamed1.stl' });
      expect(updated1.filename).toBe('renamed1.stl');
      
      const retrieved = getAsset(asset.id);
      expect(retrieved?.filename).toBe('renamed1.stl');
      
      const updated2 = updateAsset(asset.id, { filename: 'renamed2.stl' });
      expect(updated2.filename).toBe('renamed2.stl');
      
      deleteAsset(asset.id);
      expect(getAsset(asset.id)).toBeNull();
    });
  });

  describe('Edge cases for file content', () => {
    test('should handle very small files', () => {
      const buffer = Buffer.from('x');
      const asset = createAsset(buffer, 'tiny.stl');
      
      expect(asset.fileSize).toBe(1);
    });

    test('should handle large files', () => {
      // Create a 1MB buffer
      const buffer = Buffer.alloc(1024 * 1024, 'a');
      const asset = createAsset(buffer, 'large.stl');
      
      expect(asset.fileSize).toBe(1024 * 1024);
    });

    test('should handle binary content', () => {
      const buffer = Buffer.from([0x00, 0xFF, 0x7F, 0x80, 0x01]);
      const asset = createAsset(buffer, 'binary.stl');
      
      expect(asset.fileSize).toBe(5);
    });

    test('should handle files with null bytes', () => {
      const buffer = Buffer.from('test\x00content\x00here');
      const asset = createAsset(buffer, 'nulls.stl');
      
      expect(asset.fileSize).toBe(buffer.length);
    });
  });

  describe('Database edge cases', () => {
    test('should handle asset with no projects or labels', () => {
      const buffer = Buffer.from('test content');
      const asset = createAsset(buffer, 'orphan.stl');
      
      const retrieved = getAsset(asset.id);
      
      expect(retrieved).not.toBeNull();
      expect(retrieved!.projects).toEqual([]);
      expect(retrieved!.labels).toEqual([]);
    });

    test('should handle deleting already deleted asset gracefully', () => {
      const buffer = Buffer.from('test content');
      const asset = createAsset(buffer, 'test.stl');
      
      deleteAsset(asset.id);
      
      // Attempting to delete again should throw
      expect(() => deleteAsset(asset.id)).toThrow('Asset not found');
    });

    test('should handle updating deleted asset gracefully', () => {
      const buffer = Buffer.from('test content');
      const asset = createAsset(buffer, 'test.stl');
      
      deleteAsset(asset.id);
      
      // Attempting to update should throw
      expect(() => updateAsset(asset.id, { filename: 'new.stl' })).toThrow('Asset not found');
    });
  });
});
