import { describe, test, expect } from '@jest/globals';
import {
  detectCategory,
  getExtensionsForCategory,
  getAllSupportedExtensions,
  isSupportedExtension,
} from '../categoryDetection';

describe('detectCategory', () => {
  // Test 3D Print category (Requirement 1.1)
  test('should detect .stl files as print category', () => {
    expect(detectCategory('model.stl')).toBe('print');
    expect(detectCategory('MODEL.STL')).toBe('print');
  });

  test('should detect .obj files as print category', () => {
    expect(detectCategory('model.obj')).toBe('print');
  });

  test('should detect .3mf files as print category', () => {
    expect(detectCategory('model.3mf')).toBe('print');
  });

  test('should detect .gcode files as print category', () => {
    expect(detectCategory('print.gcode')).toBe('print');
  });

  // Test Laser Cutting/Engraving category (Requirement 1.2)
  test('should detect .lbm2 files as laser category', () => {
    expect(detectCategory('design.lbm2')).toBe('laser');
  });

  test('should detect .lbrn2 files as laser category', () => {
    expect(detectCategory('design.lbrn2')).toBe('laser');
  });

  test('should detect .dxf files as laser category', () => {
    expect(detectCategory('design.dxf')).toBe('laser');
    expect(detectCategory('DESIGN.DXF')).toBe('laser');
  });

  // Test Reference category (Requirement 1.3)
  test('should detect .svg files as reference category', () => {
    expect(detectCategory('image.svg')).toBe('reference');
  });

  test('should detect .png files as reference category', () => {
    expect(detectCategory('image.png')).toBe('reference');
  });

  test('should detect .jpg files as reference category', () => {
    expect(detectCategory('image.jpg')).toBe('reference');
  });

  test('should detect .jpeg files as reference category', () => {
    expect(detectCategory('image.jpeg')).toBe('reference');
  });

  test('should detect .pdf files as reference category', () => {
    expect(detectCategory('document.pdf')).toBe('reference');
  });

  test('should detect .3ds files as reference category', () => {
    expect(detectCategory('model.3ds')).toBe('reference');
  });

  test('should detect .blend files as reference category', () => {
    expect(detectCategory('model.blend')).toBe('reference');
  });

  // Test case insensitivity
  test('should handle uppercase extensions', () => {
    expect(detectCategory('file.STL')).toBe('print');
    expect(detectCategory('file.DXF')).toBe('laser');
    expect(detectCategory('file.PNG')).toBe('reference');
  });

  test('should handle mixed case extensions', () => {
    expect(detectCategory('file.StL')).toBe('print');
    expect(detectCategory('file.DxF')).toBe('laser');
    expect(detectCategory('file.PnG')).toBe('reference');
  });

  // Test filenames with paths
  test('should handle filenames with paths', () => {
    expect(detectCategory('/path/to/model.stl')).toBe('print');
    expect(detectCategory('C:\\Users\\file.dxf')).toBe('laser');
  });

  // Test filenames with multiple dots
  test('should handle filenames with multiple dots', () => {
    expect(detectCategory('my.model.v2.stl')).toBe('print');
    expect(detectCategory('design.final.dxf')).toBe('laser');
  });

  // Test unknown extensions default to reference
  test('should default unknown extensions to reference', () => {
    expect(detectCategory('file.txt')).toBe('reference');
    expect(detectCategory('file.unknown')).toBe('reference');
  });
});

describe('getExtensionsForCategory', () => {
  test('should return print extensions', () => {
    const extensions = getExtensionsForCategory('print');
    expect(extensions).toContain('.stl');
    expect(extensions).toContain('.obj');
    expect(extensions).toContain('.3mf');
    expect(extensions).toContain('.gcode');
  });

  test('should return laser extensions', () => {
    const extensions = getExtensionsForCategory('laser');
    expect(extensions).toContain('.lbm2');
    expect(extensions).toContain('.lbrn2');
    expect(extensions).toContain('.dxf');
  });

  test('should return reference extensions', () => {
    const extensions = getExtensionsForCategory('reference');
    expect(extensions).toContain('.svg');
    expect(extensions).toContain('.png');
    expect(extensions).toContain('.jpg');
    expect(extensions).toContain('.jpeg');
    expect(extensions).toContain('.pdf');
    expect(extensions).toContain('.3ds');
    expect(extensions).toContain('.blend');
  });
});

describe('getAllSupportedExtensions', () => {
  test('should return all supported extensions', () => {
    const extensions = getAllSupportedExtensions();
    expect(extensions.length).toBeGreaterThan(0);
    expect(extensions).toContain('.stl');
    expect(extensions).toContain('.dxf');
    expect(extensions).toContain('.png');
  });
});

describe('isSupportedExtension', () => {
  test('should return true for supported extensions', () => {
    expect(isSupportedExtension('file.stl')).toBe(true);
    expect(isSupportedExtension('file.dxf')).toBe(true);
    expect(isSupportedExtension('file.png')).toBe(true);
  });

  test('should return false for unsupported extensions', () => {
    expect(isSupportedExtension('file.txt')).toBe(false);
    expect(isSupportedExtension('file.doc')).toBe(false);
  });

  test('should handle case insensitivity', () => {
    expect(isSupportedExtension('file.STL')).toBe(true);
    expect(isSupportedExtension('file.PNG')).toBe(true);
  });
});
