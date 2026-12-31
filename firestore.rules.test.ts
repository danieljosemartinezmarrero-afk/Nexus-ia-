import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const draftPath = path.resolve(process.cwd(), 'DRAFT_firestore.rules');
const targetPath = fs.existsSync(rulesPath) ? rulesPath : draftPath;
const rules = fs.readFileSync(targetPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8'));

// Verify Rules v2 & Global Default-Deny
assert.ok(rules.includes("rules_version = '2';"), 'Rules version 2 required');
assert.ok(rules.includes('match /{document=**} {\n      allow read, write: if false;'), 'Global catch-all deny required');

// Verify all blueprint collections are matched
for (const collectionPath of Object.keys(blueprint.firestore)) {
  const leaf = collectionPath.split('/').slice(-2).join('/');
  assert.ok(rules.includes(`match /${leaf}`), `Missing rule block for ${collectionPath}`);
}

// Verify Eight Pillars invariants
assert.ok(rules.includes('function isValidId(id)'), 'Missing isValidId helper');
assert.ok(rules.includes('function isVerifiedUser()'), 'Missing isVerifiedUser helper');
assert.ok(rules.includes('email_verified == true'), 'Must mandate email_verified == true');
assert.ok(rules.includes('allow list: if false;'), 'users collection must forbid listing PII');
assert.ok(rules.includes('isValidUserProfile(incoming(), userId)'), 'UserProfile validation helper required');
assert.ok(rules.includes('isValidSyncState(incoming(), userId)'), 'SyncState validation helper required');
assert.ok(rules.includes('isValidLinkedApp(incoming(), userId)'), 'LinkedApp validation helper required');
assert.ok(rules.includes('isValidSyncLog(incoming(), userId)'), 'SyncLog validation helper required');
assert.ok(rules.includes('incoming().createdAt == request.time'), 'Strict create timestamp required');
assert.ok(rules.includes('incoming().updatedAt == request.time'), 'Strict update timestamp required');
assert.ok(rules.includes("data.url.matches('^https?://.+$')"), 'URL scheme hardening required');
assert.ok(!/allow\s+(read|list)\s*:\s*if\s+isSignedIn\(\)\s*;/.test(rules), 'No blanket isSignedIn() reads/lists allowed');

console.log('SECURITY_RULES_SPEC_OK', { target: path.basename(targetPath), collections: Object.keys(blueprint.firestore).length });
