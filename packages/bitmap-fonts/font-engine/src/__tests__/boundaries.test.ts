import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

test('engine packages form an acyclic graph with declared dependencies and no UI imports', () => {
  const packages = ['font-core', 'browser-core', 'export-core', 'font-renderer', 'project-core', 'font-engine'];
  const checked = new Set<string>();
  function visit(name: string, path: string[]) {
    assert.ok(!path.includes(name), [...path, name].join(' -> '));
    if (checked.has(name)) return;
    const directory = join(ROOT, name, name === 'export-core' ? 'adapter' : '');
    const dependencies = Object.keys(JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')).dependencies);
    for (const dep of dependencies) {
      if (dep.startsWith('@snowb/')) visit(dep.slice(7), [...path, name]);
    }
    const src = join(directory, 'src');
    for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.ts') || file.includes('__tests__')) continue;
      const full = join(src, file);
      for (const { fileName: specifier } of ts.preProcessFile(readFileSync(full, 'utf8')).importedFiles) {
        const where = name + '/' + file + ' imports ' + specifier;
        if (specifier.startsWith('.')) {
          assert.ok(resolve(dirname(full), specifier).startsWith(src + sep), where);
        } else {
          assert.doesNotMatch(specifier, /^(react(-dom)?|@legendapp|@mui|src|@manticore\/desktop)(\/|$)/, where);
          assert.ok(
            specifier.startsWith('@snowb/' + name + '/') ||
              dependencies.some((dep) => specifier === dep || specifier.startsWith(dep + '/')),
            where
          );
        }
      }
    }
    checked.add(name);
  }
  for (const name of packages) visit(name, []);
});

test('font-engine source modules have no cycles, including type-only imports', () => {
  const src = join(ROOT, 'font-engine', 'src');
  const checked = new Set<string>();
  function visit(file: string, path: string[]) {
    assert.ok(!path.includes(file), [...path, file].join(' -> '));
    if (checked.has(file)) return;
    const source = readFileSync(file, 'utf8');
    for (const { fileName } of ts.preProcessFile(source).importedFiles) {
      if (fileName.startsWith('.')) visit(resolve(dirname(file), fileName + '.ts'), [...path, file]);
    }
    checked.add(file);
  }
  for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
    if (file.endsWith('.ts') && !file.includes('__tests__')) visit(join(src, file), []);
  }
});
