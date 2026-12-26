import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Create an isolated fake repo root with libs, registry and template.
 */
export function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), '5ketch-test-'));
  fs.mkdirSync(path.join(root, 'libs'), { recursive: true });
  fs.mkdirSync(path.join(root, 'sketches', '_template'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'sketches', '_template', 'sketch.js'),
    '// template\nfunction setup() {}\n',
  );
  fs.writeFileSync(path.join(root, 'libs', 'p5.js'), '/* p5 dev stub (FES enabled build) */\n');
  fs.writeFileSync(path.join(root, 'libs', 'p5.min.js'), '/* p5 stub */\n');
  fs.writeFileSync(path.join(root, 'libs', 'p5.sound.min.js'), '/* p5.sound stub */\n');
  fs.writeFileSync(path.join(root, 'libs', 'easing.js'), 'const Easing = {};\n');
  fs.writeFileSync(
    path.join(root, 'libs', 'registry.json'),
    `${JSON.stringify(
      {
        libraries: [
          { id: 'p5', name: 'p5.js', src: 'libs/p5.min.js', version: '1.11.13', builtin: true },
          { id: 'p5-sound', name: 'p5.sound.js', src: 'libs/p5.sound.min.js', version: '1.0.1', builtin: false },
          { id: 'easing', name: 'easing.js', src: 'libs/easing.js', version: '0.1.0', builtin: false },
        ],
      },
      null,
      2,
    )}\n`,
  );
  return {
    root,
    cleanup() {
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}
