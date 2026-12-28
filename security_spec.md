# Security Specification — GSTech Owner Dashboard

## 1. Data Invariants
- `services`: Public visitors can only read/list documents where `status == 'Publicado'`. Only verified Owner (`Controlador Geral`) can create, edit, or delete services. All strings and the `deliverables` list (`<= 20`) are strictly bounded.
- `gallery`: Public visitors can only read/list documents where `status == 'Publicado'`. `year` must strictly match `^[0-9]{4}$`. Only verified Owner can write.
- `notifications`: Anyone can submit a contact or newsletter notification ONLY with `status == 'new'`, `type` in `['contact', 'newsletter']`, and server timestamp `request.time`. Only verified Owner can read, list, update status, or delete (PII protection).
- `staff`: Contains employee PII (`email`, `phone`, `role`). Strictly hidden from unauthenticated users. Only verified Owner (`Controlador Geral`) can read, list, create, update, or delete workers.
- `staff/{staffId}/private/{docId}`: Stores server-generated `scrypt` password hashes only (never plaintext). Enforces Master Gate (`exists(/databases/$(database)/documents/staff/$(staffId))`) and is restricted exclusively to verified Owner.
- `activities`: Append-only operational timeline restricted to verified Owner.
- `settings/company`: Publicly readable non-sensitive branding info; writable exclusively by verified Owner.

## 2. Adversarial Payloads ("Dirty Dozen")
1. Unauthenticated read on `/staff/worker-1` -> DENIED
2. Unauthenticated list on `/notifications` -> DENIED
3. Unauthenticated create on `/services/svc-1` -> DENIED
4. Contact submission with spoofed `status: "replied"` -> DENIED
5. Contact submission with forged past `createdAt` timestamp -> DENIED
6. Contact submission with shadow field `isAdmin: true` -> DENIED
7. Unverified email matching owner email writing to `/staff/x` -> DENIED
8. Non-owner reading `/staff/worker-1/private/auth` -> DENIED
9. Creating `/staff/missing/private/auth` when parent does not exist -> DENIED
10. Service creation with 1.5 KB document ID poisoning -> DENIED
11. Service creation with `deliverables` array containing 25 entries -> DENIED
12. Gallery creation with invalid `year: "26"` -> DENIED
