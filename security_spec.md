# Security Specification — Nexus Sync & Auth

## 1. Data Invariants
1. **Default Deny**: Any unmatched path must return `PERMISSION_DENIED` for both `read` and `write`.
2. **Strict Ownership & PII Isolation**: `users/{userId}` contains `email` and `photoURL`. Only `request.auth.uid == userId` may `get`, `create`, or `update` it. No `list` access on `users`.
3. **Verified Writes Only**: All mutations (`create`, `update`, `delete`) require `request.auth.token.email_verified == true`.
4. **Master Gate**: Documents under `users/{userId}/syncState`, `users/{userId}/linkedApps`, and `users/{userId}/syncLogs` require the parent `users/{userId}` document to exist (`exists()` / `existsAfter()`) and `resource.data.ownerId == request.auth.uid` on reads/lists.
5. **Immutable Fields**: `uid` / `ownerId` and `createdAt` can never change on update.
6. **Temporal Integrity**: `createdAt` and `updatedAt` must equal `request.time`.
7. **ID Hardening**: All single-doc IDs (`userId`, `stateId`, `appId`, `logId`) must match `^[a-zA-Z0-9_\-]+$` and be `<= 128` chars.
8. **Strict Key Allowlists & Size Bounds**: Every `create` verifies `keys().hasAll(...) && keys().hasOnly(...)`; every `update` verifies `isValid[Entity](incoming())` and `diff(existing()).affectedKeys().hasOnly(...)`.

## 2. The "Dirty Dozen" Payloads (All MUST Return `PERMISSION_DENIED`)
1. Unauthenticated read on `/users/uid1`.
2. Cross-user read on `/users/otherUid/syncState/preferences`.
3. Unverified email user creating `/users/uid1`.
4. Shadow field (`isAdmin: true`) injected on `/users/uid1` create.
5. Spoofed `ownerId` (`"otherUid"`) on `/users/uid1/linkedApps/app1`.
6. Client-forged `createdAt` timestamp (`new Date(2020, 0, 1)`) on `/users/uid1/syncState/beyblade`.
7. Poisoned document ID (`"bad/id$with%chars"` or 200-char ID) on `/users/uid1/linkedApps/{appId}`.
8. Invalid URL scheme (`"javascript:alert(1)"`) on `LinkedApp.url`.
9. Oversized string (`name` > 60 chars) on `LinkedApp.name`.
10. Modifying immutable `createdAt` or `ownerId` during `update` of `SyncState`.
11. Value poisoning (`syncCount: -5` or `"abc"`) on `LinkedApp.update`.
12. Unscoped `list` attempt by another signed-in user on `/users/otherUid/syncLogs`.
