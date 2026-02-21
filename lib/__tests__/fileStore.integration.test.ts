import fs from 'fs';
import path from 'path';
import { storeFile, getFilePath, removeReference } from '../fileStore';
import { getDatabase, closeDatabase } from '../db';

/**
 * Integration tests to verify FileStore meets design requirements
 */
describe('FileStore Integration Tests', () => {
  const testDbPath = path.join(__dirname, 'test-integration.db');
  const testStoragePath = path.join(__dirname, 'test-integration-storage');

  beforeAll(() => {
    process.env.DATABASE_PATH = testDbPath;
    process.env.STORAGE_PATH = testStoragePath;
  });

  beforeEach(() => {
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
    closeDatabase();
    getDatabase();
  });

  afterEach(() => {
    closeDatabase();
  });

  afterAll(() => {
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
    delete process.env.DATABASE_PATH;
    delete process.env.STORAGE_PATH;
  });

  /**
   * Requirement 1.4: Store exactly one copy on disk regardless of references
   * Requirement 5.1: Detect duplicate and reuse existing file
   * Requirement 5.4: Use file content hashing to detect duplicates
   */
  test('should store only one copy of identical content with different filenames', () => {
    const content = Buffer.from('This is the same content');
    
    // Upload same content with different "filenames" (simulated)
    const result1 = storeFile(content);
    const result2 = storeFile(content);
    const result3 = storeFile(content);
    
    // All should have same hash
    expect(result1.contentHash).toBe(result2.contentHash);
    expect(result2.contentHash).toBe(result3.contentHash);
    
    // All should point to same file path
    expect(result1.filePath).toBe(result2.filePath);
    expect(result2.filePath).toBe(result3.filePath);
    
    // Only first should be new
    expect(result1.wasNew).toBe(true);
    expect(result2.wasNew).toBe(false);
    expect(result3.wasNew).toBe(false);
    
    // Only one file should exist on disk
    const files = getAllFilesInDirectory(testStoragePath);
    expect(files.length).toBe(1);
  });

  /**
   * Requirement 5.3: Delete file from disk when last reference is removed
   */
  test('should delete file when last reference is removed', () => {
    const content = Buffer.from('Content to be deleted');
    
    // Store file three times (3 references)
    const result1 = storeFile(content);
    storeFile(content);
    storeFile(content);
    
    // File should exist
    expect(fs.existsSync(result1.filePath)).toBe(true);
    
    // Remove two references - file should still exist
    removeReference(result1.contentHash);
    removeReference(result1.contentHash);
    expect(fs.existsSync(result1.filePath)).toBe(true);
    
    // Remove last reference - file should be deleted
    removeReference(result1.contentHash);
    expect(fs.existsSync(result1.filePath)).toBe(false);
  });

  /**
   * Verify directory structure: storage/files/{aa}/{bb}/{hash}
   */
  test('should create correct directory structure based on hash', () => {
    const content = Buffer.from('Test directory structure');
    const result = storeFile(content);
    
    const hash = result.contentHash;
    const firstTwo = hash.substring(0, 2);
    const nextTwo = hash.substring(2, 4);
    
    // Verify path contains correct structure
    expect(result.filePath).toContain(path.join(firstTwo, nextTwo, hash));
    
    // Verify directories exist
    const parentDir = path.dirname(result.filePath);
    expect(fs.existsSync(parentDir)).toBe(true);
  });

  /**
   * Verify SHA-256 hashing produces consistent results
   */
  test('should produce consistent SHA-256 hashes', () => {
    const content = Buffer.from('Consistent hashing test');
    
    const result1 = storeFile(content);
    const result2 = storeFile(content);
    
    // Hash should be 64 characters (SHA-256 in hex)
    expect(result1.contentHash).toHaveLength(64);
    expect(result1.contentHash).toMatch(/^[a-f0-9]{64}$/);
    
    // Same content should always produce same hash
    expect(result1.contentHash).toBe(result2.contentHash);
  });

  /**
   * Verify getFilePath retrieval works correctly
   */
  test('should retrieve file path by content hash', () => {
    const content = Buffer.from('Retrieval test');
    const result = storeFile(content);
    
    const retrievedPath = getFilePath(result.contentHash);
    
    expect(retrievedPath).toBe(result.filePath);
    expect(retrievedPath).not.toBeNull();
    
    // Verify file actually exists at that path
    expect(fs.existsSync(retrievedPath!)).toBe(true);
  });

  /**
   * Test with realistic file sizes and content
   */
  test('should handle realistic file scenarios', () => {
    // Simulate a small STL file (binary content)
    const stlContent = Buffer.from([
      0x53, 0x54, 0x4C, // STL header
      ...Array(1000).fill(0).map(() => Math.floor(Math.random() * 256))
    ]);
    
    // Simulate a text file (laser cutting gcode)
    const gcodeContent = Buffer.from('G0 X10 Y20\nG1 X30 Y40 F1000\n');
    
    const stlResult = storeFile(stlContent);
    const gcodeResult = storeFile(gcodeContent);
    
    // Both should be stored successfully
    expect(fs.existsSync(stlResult.filePath)).toBe(true);
    expect(fs.existsSync(gcodeResult.filePath)).toBe(true);
    
    // Should have different hashes
    expect(stlResult.contentHash).not.toBe(gcodeResult.contentHash);
    
    // Content should be preserved
    const storedStl = fs.readFileSync(stlResult.filePath);
    const storedGcode = fs.readFileSync(gcodeResult.filePath);
    
    expect(storedStl).toEqual(stlContent);
    expect(storedGcode).toEqual(gcodeContent);
  });
});

/**
 * Helper function to recursively get all files in a directory
 */
function getAllFilesInDirectory(dir: string): string[] {
  if (!fs.existsSync(dir)) {
    return [];
  }
  
  const files: string[] = [];
  const items = fs.readdirSync(dir);
  
  for (const item of items) {
    const fullPath = path.join(dir, item);
    const stat = fs.statSync(fullPath);
    
    if (stat.isDirectory()) {
      files.push(...getAllFilesInDirectory(fullPath));
    } else {
      files.push(fullPath);
    }
  }
  
  return files;
}
