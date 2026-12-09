RENTA FINISHED UPDATE

This update is based on the RENTA project snapshot at GitHub commit a35df5d (main). It contains only files changed or added by this review compared with the uploaded RENTA.zip snapshot. It does not include .git, node_modules, .env files, local database files, or server/storage.

HOW TO APPLY
1. Back up your current RENTA folder first.
2. Close the Vite client and Express server.
3. Extract this ZIP into the parent folder that contains your RENTA folder, allowing the RENTA folder contents to merge and overwrite matching files.
4. Do not overwrite or delete your .env files, server/storage, or local database data.
5. From client, run npm ci, then npm run build.
6. From server, run npm ci, then npm run build and npm test.
7. Start the server and client, then test the four roles and installed PWA.

IMPORTANT
- The single-root Super Admin policy is intentional. The first Super Admin is created through `npm run create:superadmin` from server. The app does not create or promote another Super Admin.
- Email change, current account lookup, logout, active sessions, sign-in history, and session revocation routes are now registered because the settings UI depends on them.
- This update has not been pushed to GitHub. Review and test it locally before committing.
