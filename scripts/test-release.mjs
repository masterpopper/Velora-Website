import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const tests=["tests/admin-access-preservation.test.mjs", "tests/admin-password.test.mjs", "tests/automatic-setup.test.mjs", "tests/cancel-http.test.mjs", "tests/customer-pair-checkout.test.mjs", "tests/customer-routes.test.mjs", "tests/delivery-page.test.mjs", "tests/fixtures.test.mjs", "tests/http-full-flow.test.mjs", "tests/legacy-receipt.test.mjs", "tests/migration-preflight.test.mjs", "tests/monthly-checkout.test.mjs", "tests/monthly-webhook.test.mjs", "tests/pairing.test.mjs", "tests/registration-recovery.test.mjs", "tests/relink.test.mjs"];
const result=spawnSync(process.execPath,['--test',...tests],{cwd:fileURLToPath(new URL('../',import.meta.url)),stdio:'inherit'});
if(result.error)throw result.error;process.exit(result.status??1);
