import path from 'path';

/**
 * File extension to category mapping
 * Based on requirements 1.1, 1.2, 1.3
 */
const CATEGORY_EXTENSIONS = {
  print: ['.stl', '.obj', '.3mf', '.gcode'],
  laser: ['.lbm2', '.lbrn2', '.dxf'],
  reference: ['.svg', '.png', '.jpg', '.jpeg', '.pdf', '.3ds', '.blend'],
} as const;

/**
 * Detect the category of a file based on its extension
 * 
 * @param filename - The filename to detect category for
 * @returns The detected category: 'print', 'laser', or 'reference'
 * 
 * Requirements:
 * - 1.1: .stl, .obj, .3mf, .gcode → 3D Print
 * - 1.2: .lbm2, .lbrn2, .svg (for cutting), .dxf → Laser Cutting/Engraving
 * - 1.3: .svg, .png, .jpg, .jpeg, .pdf, .3ds, .blend → Reference
 * 
 * Note: .svg can be both laser or reference. Defaults to reference.
 */
export function detectCategory(filename: string): 'print' | 'laser' | 'reference' {
  const ext = path.extname(filename).toLowerCase();

  if (CATEGORY_EXTENSIONS.print.includes(ext as any)) {
    return 'print';
  }

  if (CATEGORY_EXTENSIONS.laser.includes(ext as any)) {
    return 'laser';
  }

  if (CATEGORY_EXTENSIONS.reference.includes(ext as any)) {
    return 'reference';
  }

  // Default to reference for unknown extensions
  // This handles .svg and any other file types
  return 'reference';
}

/**
 * Get all supported extensions for a category
 */
export function getExtensionsForCategory(category: 'print' | 'laser' | 'reference'): readonly string[] {
  return CATEGORY_EXTENSIONS[category];
}

/**
 * Get all supported extensions across all categories
 */
export function getAllSupportedExtensions(): string[] {
  return [
    ...CATEGORY_EXTENSIONS.print,
    ...CATEGORY_EXTENSIONS.laser,
    ...CATEGORY_EXTENSIONS.reference,
  ];
}

/**
 * Check if a file extension is supported
 */
export function isSupportedExtension(filename: string): boolean {
  const ext = path.extname(filename).toLowerCase();
  return getAllSupportedExtensions().includes(ext);
}
