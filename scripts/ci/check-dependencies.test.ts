import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { addedPackages, isDeniedLicense, licenseText, lockEntries, newAdvisories, packageKey, type Lockfile } from './check-dependencies.ts';

const BASE: Lockfile = {
  packages: {
    '': { version: '0.1.0' },
    'node_modules/next': { version: '16.4.6', license: 'MIT' },
    'node_modules/semver': { version: '7.6.0', license: 'ISC' },
    'node_modules/@babel/core/node_modules/semver': { version: '6.3.1' },
  },
};
const HEAD: Lockfile = {
  packages: {
    '': { version: '0.1.0' },
    'node_modules/next': { version: '16.4.6', license: 'MIT' },
    // Upgraded.
    'node_modules/semver': { version: '7.7.0', license: 'ISC' },
    'node_modules/@babel/core/node_modules/semver': { version: '6.3.1' },
    // Added, twice at the same version: counted once.
    'node_modules/left-pad': { version: '1.3.0' },
    'node_modules/a/node_modules/left-pad': { version: '1.3.0' },
    // An alias: the real name counts.
    'node_modules/my-lodash': { name: 'lodash', version: '4.17.21', license: 'MIT' },
    // A workspace link and a local folder aren't from the registry.
    'node_modules/local': { link: true },
    'packages/local': { version: '1.0.0' },
  },
};

describe('what the pull request brings in', () => {
  test('added and upgraded package versions, once each, by their real names', () => {
    const added = addedPackages(lockEntries(BASE), lockEntries(HEAD)).map(packageKey);
    assert.deepEqual(added.sort(), ['left-pad@1.3.0', 'lodash@4.17.21', 'semver@7.7.0']);
  });

  test('no base lockfile: everything is new', () => {
    assert.equal(addedPackages(lockEntries(null), lockEntries(BASE)).length, 3);
  });

  test('the lockfile license, in its old shapes too', () => {
    assert.equal(licenseText('MIT'), 'MIT');
    assert.equal(licenseText({ type: 'ISC' }), 'ISC');
    assert.equal(licenseText([{ type: 'MIT' }, { type: 'GPL-3.0-only' }]), '(MIT) OR (GPL-3.0-only)');
    assert.equal(licenseText(''), undefined);
    assert.equal(licenseText(undefined), undefined);
  });
});

describe('licenses', () => {
  test('permissive licenses and LGPL pass', () => {
    for (const license of ['MIT', 'ISC', 'Apache-2.0', 'BSD-3-Clause', '0BSD', 'LGPL-3.0-only', '(MIT OR Apache-2.0)', 'MPL-2.0']) {
      assert.equal(isDeniedLicense(license), false, license);
    }
  });

  test('GPL and AGPL fail, in current and deprecated spellings, with or without an exception', () => {
    for (const license of ['GPL-3.0-only', 'AGPL-3.0-or-later', 'GPL-3.0', 'GPL-2.0+', 'agpl-3.0', 'GPL-2.0-only WITH Classpath-exception-2.0']) {
      assert.equal(isDeniedLicense(license), true, license);
    }
  });

  test('a choice passes when one option is allowed; a combination fails when one part is denied', () => {
    assert.equal(isDeniedLicense('MIT OR GPL-3.0-only'), false);
    assert.equal(isDeniedLicense('(GPL-2.0-only OR AGPL-3.0-only)'), true);
    assert.equal(isDeniedLicense('MIT AND GPL-2.0-or-later'), true);
    assert.equal(isDeniedLicense('MIT AND (Apache-2.0 OR GPL-3.0-only)'), false);
    assert.equal(isDeniedLicense('(MIT) OR (GPL-3.0-only)'), false);
  });
});

describe('vulnerabilities', () => {
  const head = lockEntries(HEAD);
  const added = addedPackages(lockEntries(BASE), head);
  const report = {
    vulnerabilities: {
      semver: {
        nodes: ['node_modules/semver', 'node_modules/@babel/core/node_modules/semver'],
        via: [
          { title: 'ReDoS', url: 'https://github.com/advisories/GHSA-1', severity: 'high' },
          { title: 'Minor', url: 'https://github.com/advisories/GHSA-2', severity: 'moderate' },
        ],
      },
      // Only through a dependency's advisory: reported on that dependency, not here.
      lodash: { nodes: ['node_modules/my-lodash'], via: ['semver'] },
      // Already on the base branch: not this pull request's doing.
      next: { nodes: ['node_modules/next'], via: [{ title: 'Old', url: 'https://github.com/advisories/GHSA-3', severity: 'critical' }] },
    },
  };

  test('only High and Critical advisories of the packages the pull request brings in fail it', () => {
    assert.deepEqual(newAdvisories(report, head, added), [
      { package: 'semver@7.7.0', severity: 'high', title: 'ReDoS', url: 'https://github.com/advisories/GHSA-1' },
    ]);
  });

  test('nothing added, nothing to report', () => {
    assert.deepEqual(newAdvisories(report, head, []), []);
  });
});
