import { describe, test, expect } from '@jest/globals';
import fc from 'fast-check';
import { detectCategory } from '../categoryDetection';

describe('detectCategory - Property-Based Tests', () => {
  // **Validates: Requirements 1.1, 1.2, 1.3**
  // Property 1: Category Detection by Extension
  test('Property 1: should correctly map any valid extension to exactly one category', () => {
    // Define the extension mappings
    const printExtensions = ['.stl', '.obj', '.3mf', '.gcode'];
    const laserExtensions = ['.lbm2', '.lbrn2', '.dxf'];
    const referenceExtensions = ['.svg', '.png', '.jpg', '.jpeg', '.pdf', '.3ds', '.blend'];

    // Create an arbitrary that generates filenames with known extensions
    const extensionArb = fc.oneof(
      fc.constantFrom(...printExtensions).map(ext => ({ ext, expected: 'print' as const })),
      fc.constantFrom(...laserExtensions).map(ext => ({ ext, expected: 'laser' as const })),
      fc.constantFrom(...referenceExtensions).map(ext => ({ ext, expected: 'reference' as const }))
    );

    // Generate filenames with various patterns
    const filenameArb = fc.tuple(
      fc.stringMatching(/^[a-zA-Z0-9_-]+$/), // Base filename
      extensionArb
    ).map(([name, { ext, expected }]) => ({
      filename: `${name}${ext}`,
      expected
    }));

    fc.assert(
      fc.property(
        filenameArb,
        ({ filename, expected }) => {
          const result = detectCategory(filename);
          expect(result).toBe(expected);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('Property 1: should handle case-insensitive extensions', () => {
    const printExtensions = ['.stl', '.obj', '.3mf', '.gcode'];
    const laserExtensions = ['.lbm2', '.lbrn2', '.dxf'];
    const referenceExtensions = ['.svg', '.png', '.jpg', '.jpeg', '.pdf', '.3ds', '.blend'];

    // Create arbitrary for case variations
    const caseVariationArb = fc.oneof(
      fc.constantFrom(...printExtensions).map(ext => ({ ext, expected: 'print' as const })),
      fc.constantFrom(...laserExtensions).map(ext => ({ ext, expected: 'laser' as const })),
      fc.constantFrom(...referenceExtensions).map(ext => ({ ext, expected: 'reference' as const }))
    );

    const filenameWithCaseArb = fc.tuple(
      fc.stringMatching(/^[a-zA-Z0-9_-]+$/),
      caseVariationArb,
      fc.constantFrom('lower', 'upper', 'mixed')
    ).map(([name, { ext, expected }, caseType]) => {
      let finalExt = ext;
      if (caseType === 'upper') {
        finalExt = ext.toUpperCase();
      } else if (caseType === 'mixed') {
        // Mix case randomly
        finalExt = ext.split('').map((c, i) => i % 2 === 0 ? c.toUpperCase() : c.toLowerCase()).join('');
      }
      return {
        filename: `${name}${finalExt}`,
        expected
      };
    });

    fc.assert(
      fc.property(
        filenameWithCaseArb,
        ({ filename, expected }) => {
          const result = detectCategory(filename);
          expect(result).toBe(expected);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('Property 1: should handle filenames with paths', () => {
    const printExtensions = ['.stl', '.obj', '.3mf', '.gcode'];
    const laserExtensions = ['.lbm2', '.lbrn2', '.dxf'];
    const referenceExtensions = ['.svg', '.png', '.jpg', '.jpeg', '.pdf', '.3ds', '.blend'];

    const extensionArb = fc.oneof(
      fc.constantFrom(...printExtensions).map(ext => ({ ext, expected: 'print' as const })),
      fc.constantFrom(...laserExtensions).map(ext => ({ ext, expected: 'laser' as const })),
      fc.constantFrom(...referenceExtensions).map(ext => ({ ext, expected: 'reference' as const }))
    );

    // Generate filenames with various path patterns
    const pathArb = fc.oneof(
      fc.constant(''), // No path
      fc.stringMatching(/^[a-zA-Z0-9_-]+$/).map(p => `${p}/`), // Unix-style path
      fc.stringMatching(/^[a-zA-Z0-9_-]+$/).map(p => `${p}\\`), // Windows-style path
      fc.tuple(
        fc.stringMatching(/^[a-zA-Z0-9_-]+$/),
        fc.stringMatching(/^[a-zA-Z0-9_-]+$/)
      ).map(([p1, p2]) => `${p1}/${p2}/`) // Nested path
    );

    const filenameWithPathArb = fc.tuple(
      pathArb,
      fc.stringMatching(/^[a-zA-Z0-9_-]+$/),
      extensionArb
    ).map(([pathPrefix, name, { ext, expected }]) => ({
      filename: `${pathPrefix}${name}${ext}`,
      expected
    }));

    fc.assert(
      fc.property(
        filenameWithPathArb,
        ({ filename, expected }) => {
          const result = detectCategory(filename);
          expect(result).toBe(expected);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('Property 1: should handle filenames with multiple dots', () => {
    const printExtensions = ['.stl', '.obj', '.3mf', '.gcode'];
    const laserExtensions = ['.lbm2', '.lbrn2', '.dxf'];
    const referenceExtensions = ['.svg', '.png', '.jpg', '.jpeg', '.pdf', '.3ds', '.blend'];

    const extensionArb = fc.oneof(
      fc.constantFrom(...printExtensions).map(ext => ({ ext, expected: 'print' as const })),
      fc.constantFrom(...laserExtensions).map(ext => ({ ext, expected: 'laser' as const })),
      fc.constantFrom(...referenceExtensions).map(ext => ({ ext, expected: 'reference' as const }))
    );

    // Generate filenames with multiple dots
    const multiDotFilenameArb = fc.tuple(
      fc.array(fc.stringMatching(/^[a-zA-Z0-9_-]+$/), { minLength: 2, maxLength: 4 }),
      extensionArb
    ).map(([parts, { ext, expected }]) => ({
      filename: `${parts.join('.')}${ext}`,
      expected
    }));

    fc.assert(
      fc.property(
        multiDotFilenameArb,
        ({ filename, expected }) => {
          const result = detectCategory(filename);
          expect(result).toBe(expected);
        }
      ),
      { numRuns: 100 }
    );
  });

  test('Property 1: should default unknown extensions to reference', () => {
    // Generate arbitrary unknown extensions
    const unknownExtensionArb = fc.stringMatching(/^[a-z]{2,5}$/)
      .filter(ext => {
        const allKnownExtensions = [
          'stl', 'obj', '3mf', 'gcode',
          'lbm2', 'lbrn2', 'dxf',
          'svg', 'png', 'jpg', 'jpeg', 'pdf', '3ds', 'blend'
        ];
        return !allKnownExtensions.includes(ext);
      });

    const filenameWithUnknownExtArb = fc.tuple(
      fc.stringMatching(/^[a-zA-Z0-9_-]+$/),
      unknownExtensionArb
    ).map(([name, ext]) => `${name}.${ext}`);

    fc.assert(
      fc.property(
        filenameWithUnknownExtArb,
        (filename) => {
          const result = detectCategory(filename);
          expect(result).toBe('reference');
        }
      ),
      { numRuns: 100 }
    );
  });

  test('Property 1: should always return one of the three valid categories', () => {
    // Generate completely arbitrary filenames
    const arbitraryFilenameArb = fc.tuple(
      fc.stringMatching(/^[a-zA-Z0-9_.-]+$/),
      fc.stringMatching(/^[a-z0-9]{1,5}$/)
    ).map(([name, ext]) => `${name}.${ext}`);

    fc.assert(
      fc.property(
        arbitraryFilenameArb,
        (filename) => {
          const result = detectCategory(filename);
          expect(['print', 'laser', 'reference']).toContain(result);
        }
      ),
      { numRuns: 100 }
    );
  });
});
