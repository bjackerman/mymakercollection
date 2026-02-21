import { describe, test, expect, beforeEach, afterEach } from '@jest/globals';
import fc from 'fast-check';
import { createAsset, deleteAsset, getAsset, updateAsset, getAssetFilePath } from '../assetService';
import { getDatabase, closeDatabase } from '../db';
import { getFileRef, getStoragePath } from '../fileStore';
import fs from 'fs';
import path from 'path';

describe('createAsset - Property-Based Tests', () => {
  const testDbPath = path.join(__dirname, 'test-asset-service-pbt.db');
  const testStoragePath = path.join(__dirname, 'test-storage-pbt');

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

  // **Validates: Requirements 1.1, 1.2, 1.3**
  // Property 1: Category Detection by Extension
  test('Property 1: should correctly categorize files by extension', () => {
    const printExtensions = ['.stl', '.obj', '.3mf', '.gcode'];
    const laserExtensions = ['.lbm2', '.lbrn2', '.dxf'];
    const referenceExtensions = ['.svg', '.png', '.jpg', '.jpeg', '.pdf', '.3ds', '.blend'];

    const extensionArb = fc.oneof(
      fc.constantFrom(...printExtensions).map(ext => ({ ext, expected: 'print' as const })),
      fc.constantFrom(...laserExtensions).map(ext => ({ ext, expected: 'laser' as const })),
      fc.constantFrom(...referenceExtensions).map(ext => ({ ext, expected: 'reference' as const }))
    );

    const filenameArb = fc.tuple(
      fc.stringMatching(/^[a-zA-Z0-9_-]+$/),
      extensionArb
    ).map(([name, { ext, expected }]) => ({
      filename: `${name}${ext}`,
      expected
    }));

    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 1, maxLength: 1000 }),
        filenameArb,
        (buffer, { filename, expected }) => {
          const asset = createAsset(Buffer.from(buffer), filename);
          expect(asset.category).toBe(expected);
        }
      ),
      { numRuns: 100 }
    );
  });

  // **Validates: Requirements 1.4, 5.1, 5.2, 5.4**
  // Property 2: Content-Based File Deduplication
  test('Property 2: should deduplicate files with same content', () => {
    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 1, maxLength: 1000 }),
        fc.array(fc.stringMatching(/^[a-zA-Z0-9_-]+$/), { minLength: 2, maxLength: 5 }),
        (content, names) => {
          const buffer = Buffer.from(content);
          const filenames = names.map(name => `${name}.stl`);
          
          // Upload same content with different filenames
          const assets = filenames.map(filename => createAsset(buffer, filename));
          
          // All assets should have the same content hash
          const uniqueHashes = new Set(assets.map(a => a.contentHash));
          expect(uniqueHashes.size).toBe(1);
          
          // Check file reference count matches number of assets
          const fileRef = getFileRef(assets[0].contentHash);
          expect(fileRef).not.toBeNull();
          expect(fileRef!.refCount).toBe(assets.length);
        }
      ),
      { numRuns: 50 }
    );
  });

  // **Validates: Requirements 6.1**
  // Property 19: Metadata Capture on Upload
  test('Property 19: should capture all required metadata on upload', () => {
    const validExtensions = ['.stl', '.obj', '.png', '.pdf', '.dxf'];
    
    const filenameArb = fc.tuple(
      fc.stringMatching(/^[a-zA-Z0-9_-]+$/),
      fc.constantFrom(...validExtensions)
    ).map(([name, ext]) => `${name}${ext}`);

    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 1, maxLength: 1000 }),
        filenameArb,
        (content, filename) => {
          const buffer = Buffer.from(content);
          const beforeUpload = Date.now();
          
          const asset = createAsset(buffer, filename);
          
          const afterUpload = Date.now();
          
          // Verify all required metadata fields are present
          expect(asset.id).toBeDefined();
          expect(typeof asset.id).toBe('string');
          expect(asset.id.length).toBeGreaterThan(0);
          
          expect(asset.filename).toBe(filename);
          expect(asset.originalName).toBe(filename);
          
          expect(asset.contentHash).toBeDefined();
          expect(typeof asset.contentHash).toBe('string');
          expect(asset.contentHash.length).toBe(64); // SHA-256 hex length
          
          expect(asset.category).toMatch(/^(print|laser|reference)$/);
          
          expect(asset.fileSize).toBe(buffer.length);
          expect(asset.fileSize).toBeGreaterThan(0);
          
          expect(asset.mimeType).toBeDefined();
          expect(typeof asset.mimeType).toBe('string');
          
          expect(asset.uploadedAt).toBeDefined();
          const uploadTime = new Date(asset.uploadedAt).getTime();
          expect(uploadTime).toBeGreaterThanOrEqual(beforeUpload);
          expect(uploadTime).toBeLessThanOrEqual(afterUpload);
        }
      ),
      { numRuns: 100 }
    );
  });

  // **Validates: Requirements 8.2**
  // Property 23: Immediate Persistence
  test('Property 23: should immediately persist changes to database', () => {
    const validExtensions = ['.stl', '.obj', '.png', '.pdf', '.dxf'];
    
    const filenameArb = fc.tuple(
      fc.stringMatching(/^[a-zA-Z0-9_-]+$/),
      fc.constantFrom(...validExtensions)
    ).map(([name, ext]) => `${name}${ext}`);

    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 1, maxLength: 1000 }),
        filenameArb,
        (content, filename) => {
          const buffer = Buffer.from(content);
          const asset = createAsset(buffer, filename);
          
          // Immediately query database without explicit save
          const db = getDatabase();
          const row = db.prepare('SELECT * FROM assets WHERE id = ?').get(asset.id);
          
          expect(row).toBeDefined();
          expect((row as any).id).toBe(asset.id);
          expect((row as any).filename).toBe(filename);
          expect((row as any).content_hash).toBe(asset.contentHash);
        }
      ),
      { numRuns: 100 }
    );
  });

  // **Validates: Requirements 1.5**
  // Property 3: Asset Deletion Cleanup
  test('Property 3: should remove asset from all projects and delete file if no other references', () => {
    const validExtensions = ['.stl', '.obj', '.png', '.pdf', '.dxf'];
    
    const filenameArb = fc.tuple(
      fc.stringMatching(/^[a-zA-Z0-9_-]+$/),
      fc.constantFrom(...validExtensions)
    ).map(([name, ext]) => `${name}${ext}`);

    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 1, maxLength: 1000 }),
        filenameArb,
        fc.integer({ min: 0, max: 5 }), // Number of projects to associate with
        fc.boolean(), // Whether to create another asset with same content
        (content, filename, numProjects, hasSharedContent) => {
          const buffer = Buffer.from(content);
          const db = getDatabase();
          
          // Create the asset to be deleted
          const asset = createAsset(buffer, filename);
          const contentHash = asset.contentHash;
          
          // Get initial file reference count (should be 1 for the asset we just created)
          const initialFileRef = getFileRef(contentHash);
          const initialRefCount = initialFileRef ? initialFileRef.refCount : 0;
          
          // Optionally create another asset with the same content
          if (hasSharedContent) {
            createAsset(buffer, `shared_${filename}`);
          }
          
          // Create projects and associate the asset with them
          const projectIds: string[] = [];
          for (let i = 0; i < numProjects; i++) {
            const projectId = `project-${i}-${Date.now()}-${Math.random()}`;
            db.prepare(`
              INSERT INTO projects (id, name, description, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?)
            `).run(projectId, `Test Project ${i}`, null, new Date().toISOString(), new Date().toISOString());
            
            // Associate asset with project
            db.prepare(`
              INSERT INTO project_assets (project_id, asset_id, added_at)
              VALUES (?, ?, ?)
            `).run(projectId, asset.id, new Date().toISOString());
            
            projectIds.push(projectId);
          }
          
          // Verify asset is associated with all projects before deletion
          const beforeAssociations = db.prepare(`
            SELECT COUNT(*) as count FROM project_assets WHERE asset_id = ?
          `).get(asset.id) as { count: number };
          expect(beforeAssociations.count).toBe(numProjects);
          
          // Get file reference count before deletion
          const beforeFileRef = getFileRef(contentHash);
          expect(beforeFileRef).not.toBeNull();
          const expectedRefCount = initialRefCount + (hasSharedContent ? 1 : 0);
          expect(beforeFileRef!.refCount).toBe(expectedRefCount);
          
          // Delete the asset
          deleteAsset(asset.id);
          
          // Verify asset is removed from database
          const assetAfterDelete = db.prepare(`
            SELECT * FROM assets WHERE id = ?
          `).get(asset.id);
          expect(assetAfterDelete).toBeUndefined();
          
          // Verify asset is removed from all project associations
          const afterAssociations = db.prepare(`
            SELECT COUNT(*) as count FROM project_assets WHERE asset_id = ?
          `).get(asset.id) as { count: number };
          expect(afterAssociations.count).toBe(0);
          
          // Verify file handling based on whether content is shared
          const afterFileRef = getFileRef(contentHash);
          if (hasSharedContent || initialRefCount > 1) {
            // File should still exist because another asset references it
            expect(afterFileRef).not.toBeNull();
            expect(afterFileRef!.refCount).toBe(expectedRefCount - 1);
            expect(fs.existsSync(afterFileRef!.filePath)).toBe(true);
          } else {
            // File should be deleted because no other assets reference it
            expect(afterFileRef).toBeNull();
            const filePath = getStoragePath(contentHash);
            expect(fs.existsSync(filePath)).toBe(false);
          }
          
          // Verify projects still exist (deletion should not affect projects)
          for (const projectId of projectIds) {
            const project = db.prepare(`
              SELECT * FROM projects WHERE id = ?
            `).get(projectId);
            expect(project).toBeDefined();
          }
        }
      ),
      { numRuns: 100 }
    );
  });

  // **Validates: Requirements 1.6, 6.5**
  // Property 4: Asset Metadata Completeness
  test('Property 4: should include complete metadata when retrieving assets', () => {
    const validExtensions = ['.stl', '.obj', '.png', '.pdf', '.dxf'];
    
    const filenameArb = fc.tuple(
      fc.stringMatching(/^[a-zA-Z0-9_-]+$/),
      fc.constantFrom(...validExtensions)
    ).map(([name, ext]) => `${name}${ext}`);

    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 1, maxLength: 1000 }),
        filenameArb,
        fc.integer({ min: 0, max: 3 }), // Number of projects to create
        fc.integer({ min: 0, max: 3 }), // Number of labels to create
        (content, filename, numProjects, numLabels) => {
          const buffer = Buffer.from(content);
          const db = getDatabase();
          
          // Create the asset
          const asset = createAsset(buffer, filename);
          
          // Create projects and associate with asset
          const projectIds: string[] = [];
          for (let i = 0; i < numProjects; i++) {
            const projectId = `project-${i}-${Date.now()}-${Math.random()}`;
            db.prepare(`
              INSERT INTO projects (id, name, description, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?)
            `).run(projectId, `Test Project ${i}`, null, new Date().toISOString(), new Date().toISOString());
            
            // Associate asset with project
            db.prepare(`
              INSERT INTO project_assets (project_id, asset_id, added_at)
              VALUES (?, ?, ?)
            `).run(projectId, asset.id, new Date().toISOString());
            
            projectIds.push(projectId);
          }
          
          // Create labels and apply to asset
          const labelIds: string[] = [];
          for (let i = 0; i < numLabels; i++) {
            const labelId = `label-${i}-${Date.now()}-${Math.random()}`;
            const labelName = `Test Label ${i}-${Date.now()}-${Math.random()}`;
            db.prepare(`
              INSERT INTO labels (id, name, created_at)
              VALUES (?, ?, ?)
            `).run(labelId, labelName, new Date().toISOString());
            
            // Apply label to asset
            db.prepare(`
              INSERT INTO asset_labels (asset_id, label_id, applied_at)
              VALUES (?, ?, ?)
            `).run(asset.id, labelId, new Date().toISOString());
            
            labelIds.push(labelId);
          }
          
          // Retrieve the asset with relations
          const retrievedAsset = getAsset(asset.id);
          
          // Verify asset was retrieved
          expect(retrievedAsset).not.toBeNull();
          expect(retrievedAsset).toBeDefined();
          
          // Verify all required metadata fields are present
          expect(retrievedAsset!.id).toBe(asset.id);
          expect(retrievedAsset!.filename).toBe(filename);
          expect(retrievedAsset!.category).toMatch(/^(print|laser|reference)$/);
          expect(retrievedAsset!.fileSize).toBe(buffer.length);
          expect(retrievedAsset!.uploadedAt).toBeDefined();
          expect(typeof retrievedAsset!.uploadedAt).toBe('string');
          
          // Verify associated projects are included
          expect(retrievedAsset!.projects).toBeDefined();
          expect(Array.isArray(retrievedAsset!.projects)).toBe(true);
          expect(retrievedAsset!.projects.length).toBe(numProjects);
          
          // Verify each project has complete metadata
          for (const project of retrievedAsset!.projects) {
            expect(project.id).toBeDefined();
            expect(project.name).toBeDefined();
            expect(project.createdAt).toBeDefined();
            expect(project.updatedAt).toBeDefined();
            expect(projectIds).toContain(project.id);
          }
          
          // Verify associated labels are included
          expect(retrievedAsset!.labels).toBeDefined();
          expect(Array.isArray(retrievedAsset!.labels)).toBe(true);
          expect(retrievedAsset!.labels.length).toBe(numLabels);
          
          // Verify each label has complete metadata
          for (const label of retrievedAsset!.labels) {
            expect(label.id).toBeDefined();
            expect(label.name).toBeDefined();
            expect(label.createdAt).toBeDefined();
            expect(labelIds).toContain(label.id);
          }
        }
      ),
      { numRuns: 100 }
    );
  });
});

// **Validates: Requirements 6.3**
// Property 20: Rename Preserves File Content
test('Property 20: should preserve file content and path when renaming asset', () => {
  const validExtensions = ['.stl', '.obj', '.png', '.pdf', '.dxf'];

  const filenameArb = fc.tuple(
    fc.stringMatching(/^[a-zA-Z0-9_-]+$/),
    fc.constantFrom(...validExtensions)
  ).map(([name, ext]) => `${name}${ext}`);

  const newNameArb = fc.tuple(
    fc.stringMatching(/^[a-zA-Z0-9_-]+$/),
    fc.constantFrom(...validExtensions)
  ).map(([name, ext]) => ({ name, ext }));

  fc.assert(
    fc.property(
      fc.uint8Array({ minLength: 1, maxLength: 1000 }),
      filenameArb,
      newNameArb,
      (content, originalFilename, { name: newName, ext: newExt }) => {
        const buffer = Buffer.from(content);

        // Create the asset
        const asset = createAsset(buffer, originalFilename);

        // Capture original file information
        const originalContentHash = asset.contentHash;
        const originalFileRef = getFileRef(originalContentHash);
        expect(originalFileRef).not.toBeNull();
        const originalFilePath = originalFileRef!.filePath;

        // Verify file exists on disk
        expect(fs.existsSync(originalFilePath)).toBe(true);

        // Read original file content
        const originalFileContent = fs.readFileSync(originalFilePath);

        // Extract extension from original filename
        const originalExt = originalFilename.split('.').pop()?.toLowerCase() || '';

        // Create new filename with same extension
        const newFilename = `${newName}.${originalExt}`;

        // Rename the asset
        const updatedAsset = updateAsset(asset.id, { filename: newFilename });

        // Property: Content hash should remain unchanged
        expect(updatedAsset.contentHash).toBe(originalContentHash);

        // Property: File path should remain unchanged
        const fileRefAfterRename = getFileRef(originalContentHash);
        expect(fileRefAfterRename).not.toBeNull();
        expect(fileRefAfterRename!.filePath).toBe(originalFilePath);

        // Property: File should still exist at the same location
        expect(fs.existsSync(originalFilePath)).toBe(true);

        // Property: File content should be identical
        const fileContentAfterRename = fs.readFileSync(originalFilePath);
        expect(Buffer.compare(originalFileContent, fileContentAfterRename)).toBe(0);

        // Property: Only the metadata filename should change
        expect(updatedAsset.filename).toBe(newFilename);
        expect(updatedAsset.id).toBe(asset.id);
        expect(updatedAsset.originalName).toBe(asset.originalName);
        expect(updatedAsset.fileSize).toBe(asset.fileSize);

        // Verify the asset can still be retrieved with correct file path
        const retrievedAsset = getAsset(asset.id);
        expect(retrievedAsset).not.toBeNull();
        expect(retrievedAsset!.contentHash).toBe(originalContentHash);

        const retrievedFilePath = getAssetFilePath(asset.id);
        expect(retrievedFilePath).toBe(originalFilePath);
      }
    ),
    { numRuns: 100 }
  );
});


  // **Validates: Requirements 6.3**
  // Property 20: Rename Preserves File Content
  test('Property 20: should preserve file content and path when renaming asset', () => {
    const validExtensions = ['.stl', '.obj', '.png', '.pdf', '.dxf'];
    
    const filenameArb = fc.tuple(
      fc.stringMatching(/^[a-zA-Z0-9_-]+$/),
      fc.constantFrom(...validExtensions)
    ).map(([name, ext]) => `${name}${ext}`);

    const newNameArb = fc.tuple(
      fc.stringMatching(/^[a-zA-Z0-9_-]+$/),
      fc.constantFrom(...validExtensions)
    ).map(([name, ext]) => ({ name, ext }));

    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 1, maxLength: 1000 }),
        filenameArb,
        newNameArb,
        (content, originalFilename, { name: newName, ext: newExt }) => {
          const buffer = Buffer.from(content);
          
          // Create the asset
          const asset = createAsset(buffer, originalFilename);
          
          // Capture original file information
          const originalContentHash = asset.contentHash;
          const originalFileRef = getFileRef(originalContentHash);
          expect(originalFileRef).not.toBeNull();
          const originalFilePath = originalFileRef!.filePath;
          
          // Verify file exists on disk
          expect(fs.existsSync(originalFilePath)).toBe(true);
          
          // Read original file content
          const originalFileContent = fs.readFileSync(originalFilePath);
          
          // Extract extension from original filename
          const originalExt = originalFilename.split('.').pop()?.toLowerCase() || '';
          
          // Create new filename with same extension
          const newFilename = `${newName}.${originalExt}`;
          
          // Rename the asset
          const updatedAsset = updateAsset(asset.id, { filename: newFilename });
          
          // Property: Content hash should remain unchanged
          expect(updatedAsset.contentHash).toBe(originalContentHash);
          
          // Property: File path should remain unchanged
          const fileRefAfterRename = getFileRef(originalContentHash);
          expect(fileRefAfterRename).not.toBeNull();
          expect(fileRefAfterRename!.filePath).toBe(originalFilePath);
          
          // Property: File should still exist at the same location
          expect(fs.existsSync(originalFilePath)).toBe(true);
          
          // Property: File content should be identical
          const fileContentAfterRename = fs.readFileSync(originalFilePath);
          expect(Buffer.compare(originalFileContent, fileContentAfterRename)).toBe(0);
          
          // Property: Only the metadata filename should change
          expect(updatedAsset.filename).toBe(newFilename);
          expect(updatedAsset.id).toBe(asset.id);
          expect(updatedAsset.originalName).toBe(asset.originalName);
          expect(updatedAsset.fileSize).toBe(asset.fileSize);
          
          // Verify the asset can still be retrieved with correct file path
          const retrievedAsset = getAsset(asset.id);
          expect(retrievedAsset).not.toBeNull();
          expect(retrievedAsset!.contentHash).toBe(originalContentHash);
          
          const retrievedFilePath = getAssetFilePath(asset.id);
          expect(retrievedFilePath).toBe(originalFilePath);
        }
      ),
      { numRuns: 100 }
    );
  });


// **Validates: Requirements 6.4**
// Property 21: Extension Preservation on Rename
test('Property 21: should preserve file extension when renaming asset', () => {
  const testDbPath = path.join(__dirname, 'test-asset-service-pbt-ext.db');
  const testStoragePath = path.join(__dirname, 'test-storage-pbt-ext');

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

  try {
    const validExtensions = ['.stl', '.obj', '.3mf', '.gcode', '.lbm2', '.lbrn2', '.dxf', '.svg', '.png', '.jpg', '.jpeg', '.pdf', '.3ds', '.blend'];

    const filenameArb = fc.tuple(
      fc.stringMatching(/^[a-zA-Z0-9_-]+$/),
      fc.constantFrom(...validExtensions)
    ).map(([name, ext]) => `${name}${ext}`);

    const newNameArb = fc.stringMatching(/^[a-zA-Z0-9_-]+$/);

    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 1, maxLength: 1000 }),
        filenameArb,
        newNameArb,
        (content, originalFilename, newName) => {
          const buffer = Buffer.from(content);

          // Create the asset
          const asset = createAsset(buffer, originalFilename);

          // Extract extension from original filename
          const originalExt = originalFilename.split('.').pop()?.toLowerCase() || '';

          // Create new filename with same extension
          const newFilenameWithSameExt = `${newName}.${originalExt}`;

          // Rename the asset with same extension - should succeed
          const updatedAsset = updateAsset(asset.id, { filename: newFilenameWithSameExt });

          // Property: Extension should be preserved
          const updatedExt = updatedAsset.filename.split('.').pop()?.toLowerCase() || '';
          expect(updatedExt).toBe(originalExt);
          expect(updatedAsset.filename).toBe(newFilenameWithSameExt);

          // Property: Attempting to rename with different extension should fail
          const differentExtensions = validExtensions.filter(ext => ext !== `.${originalExt}`);
          if (differentExtensions.length > 0) {
            const differentExt = differentExtensions[0].substring(1); // Remove leading dot
            const newFilenameWithDifferentExt = `${newName}.${differentExt}`;

            expect(() => {
              updateAsset(asset.id, { filename: newFilenameWithDifferentExt });
            }).toThrow(/extension must remain/i);
          }

          // Verify the asset still has the original extension after failed attempt
          const assetAfterFailedRename = getAsset(asset.id);
          expect(assetAfterFailedRename).not.toBeNull();
          const finalExt = assetAfterFailedRename!.filename.split('.').pop()?.toLowerCase() || '';
          expect(finalExt).toBe(originalExt);
        }
      ),
      { numRuns: 100 }
    );
  } finally {
    closeDatabase();

    // Clean up test files
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
  }
});


// **Validates: Requirements 6.4**
// Property 21: Extension Preservation on Rename
test('Property 21: should preserve file extension when renaming asset', () => {
  const testDbPath = path.join(__dirname, 'test-asset-service-pbt-ext.db');
  const testStoragePath = path.join(__dirname, 'test-storage-pbt-ext');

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

  try {
    const validExtensions = ['.stl', '.obj', '.3mf', '.gcode', '.lbm2', '.lbrn2', '.dxf', '.svg', '.png', '.jpg', '.jpeg', '.pdf', '.3ds', '.blend'];
    
    const filenameArb = fc.tuple(
      fc.stringMatching(/^[a-zA-Z0-9_-]+$/),
      fc.constantFrom(...validExtensions)
    ).map(([name, ext]) => `${name}${ext}`);

    const newNameArb = fc.stringMatching(/^[a-zA-Z0-9_-]+$/);

    fc.assert(
      fc.property(
        fc.uint8Array({ minLength: 1, maxLength: 1000 }),
        filenameArb,
        newNameArb,
        (content, originalFilename, newName) => {
          const buffer = Buffer.from(content);
          
          // Create the asset
          const asset = createAsset(buffer, originalFilename);
          
          // Extract extension from original filename
          const originalExt = originalFilename.split('.').pop()?.toLowerCase() || '';
          
          // Create new filename with same extension
          const newFilenameWithSameExt = `${newName}.${originalExt}`;
          
          // Rename the asset with same extension - should succeed
          const updatedAsset = updateAsset(asset.id, { filename: newFilenameWithSameExt });
          
          // Property: Extension should be preserved
          const updatedExt = updatedAsset.filename.split('.').pop()?.toLowerCase() || '';
          expect(updatedExt).toBe(originalExt);
          expect(updatedAsset.filename).toBe(newFilenameWithSameExt);
          
          // Property: Attempting to rename with different extension should fail
          const differentExtensions = validExtensions.filter(ext => ext !== `.${originalExt}`);
          if (differentExtensions.length > 0) {
            const differentExt = differentExtensions[0].substring(1); // Remove leading dot
            const newFilenameWithDifferentExt = `${newName}.${differentExt}`;
            
            expect(() => {
              updateAsset(asset.id, { filename: newFilenameWithDifferentExt });
            }).toThrow(/extension must remain/i);
          }
          
          // Verify the asset still has the original extension after failed attempt
          const assetAfterFailedRename = getAsset(asset.id);
          expect(assetAfterFailedRename).not.toBeNull();
          const finalExt = assetAfterFailedRename!.filename.split('.').pop()?.toLowerCase() || '';
          expect(finalExt).toBe(originalExt);
        }
      ),
      { numRuns: 100 }
    );
  } finally {
    closeDatabase();
    
    // Clean up test files
    if (fs.existsSync(testDbPath)) {
      fs.unlinkSync(testDbPath);
    }
    if (fs.existsSync(testStoragePath)) {
      fs.rmSync(testStoragePath, { recursive: true, force: true });
    }
  }
});
