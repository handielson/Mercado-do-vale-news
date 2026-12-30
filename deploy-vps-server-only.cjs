const avisoManutencao = require('./scripts/lib/aviso-manutencao.cjs'); // aviso-manutencao-v1: avisa o Doutor Davi (CCE) antes de reiniciar a API
const { Client } = require('ssh2');
require('./scripts/assert-catalog-media-contract.cjs').assertCatalogMediaContract(file => require('fs').readFileSync(require('path').join(__dirname, file), 'utf8'));
require('./tmp-tests/unit-visibility-runtime-contract.test.cjs');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '.env.vps.local') });
require('dotenv').config({ path: path.join(__dirname, '.env.local') });
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env.vps.local') });
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env.local') });

const { mercadoLivreStockWriteDeployEnv } = require('./scripts/mercado-livre-stock-write-deploy.cjs');
const mercadoLivreStockWriteEnv = mercadoLivreStockWriteDeployEnv(process.argv, process.env);

const host = process.env.VPS_SITE_HOST || process.env.VPS_HOST;
const username = process.env.VPS_SITE_USER || process.env.VPS_USER;
const password = process.env.VPS_SITE_PASSWORD || process.env.VPS_ROOT_PASSWORD || process.env.VPS_PASSWORD;
const privateKeyPath = process.env.VPS_SITE_PRIVATE_KEY || process.env.VPS_PRIVATE_KEY;
const privateKey = privateKeyPath ? fs.readFileSync(privateKeyPath) : undefined;
const localServer = path.join(__dirname, 'vps_server.js');
const localServerCjs = path.join(__dirname, 'vps_server.cjs');
const firebaseServiceAccountPath = String(process.env.FIREBASE_SERVICE_ACCOUNT_PATH || '').trim();
const mobileSalesServicePath = 'services/mobileSalesPushService.cjs';
const marketplaceSaleFinancialsPath = 'services/marketplaceSaleFinancials.cjs';
const productManualCostPath = 'services/productManualCost.cjs';
const agentCostApiPath = 'services/agentCostApi.cjs';
const marketplaceSalesStorePath = 'services/marketplaceSalesStore.cjs';
const tiktokFinanceFeesPath = 'services/tiktokFinanceFees.cjs';
const marketingCampaignServicePath = 'services/marketingCampaignApi.cjs';
const metaAttendanceServicePaths = ['services/metaAttendanceCore.cjs', 'services/metaAttendanceServer.cjs', 'services/metaAttendanceReplies.cjs', 'services/metaAttendanceTransport.cjs', 'services/metaAttendanceMedia.cjs'];
const phonePriceListServicePaths = [
  'services/socialStoryPriceListBatches.cjs',
  'services/whatsappStatusReconcile.cjs',
  'services/phonePriceListArtwork.cjs',
  'services/phonePriceListServer.cjs',
  'services/promoPricingCore.cjs',
  'services/promoCampaignArtwork.cjs',
  'services/promoCampaignServer.cjs',
  'services/productPromoMediaServer.cjs',
  'services/productPromotionsList.cjs',
];
const n8nBotConversationContextPath = 'services/n8nBotConversationContext.cjs';
const evolutionWebhookRelayPath = 'services/evolutionWebhookRelay.cjs';
const n8nAdminHandoffRelayPath = 'services/n8nAdminHandoffRelay.cjs';
const customerSelfServicePath = 'services/customerSelfServiceServer.cjs';
const customerGoogleAuthPath = 'services/customerGoogleAuthServer.cjs';
const autoresponderCatalogPreferencesPath = 'services/autoresponderCatalogPreferences.cjs';
const ZXING_WASM_VERSION = '3.1.5';
const smartphonePhotoIntakeServiceFiles = [
  'services/smartphoneModelFamily.cjs',
  'services/physicalRamCore.cjs',
  'services/smartphonePhotoIntakeCore.cjs',
  'services/smartphonePhotoIntakeServer.cjs',
  'services/smartphoneBarcodeCrossCheck.cjs',
  'services/smartphoneBarcodeReader.cjs',
  'services/smartphonePriceGroupsCore.cjs',
  'services/smartphonePriceGroupsServer.cjs',
  'services/smartphoneMovingAverageCore.cjs',
  'services/smartphoneMovingAverageServer.cjs',
  'services/smartphoneModelSpecs.mjs',
  'services/modelBlingMapping.mjs',
];
const mercadoLivreServicePath = 'services/mercadoLivreServer.cjs';
const mercadoLivrePublicationPath = 'services/mercadoLivrePublication.cjs';
const mercadoLivreListingPricePath = 'services/mercadoLivreListingPrice.cjs';
const mercadoLivreListingStockPath = 'services/mercadoLivreListingStock.cjs';
const tiktokShopFulfillmentServicePath = 'services/tiktokShopFulfillmentService.cjs';
const tiktokShopAutomationPaths = [
  tiktokShopFulfillmentServicePath,
  'services/tiktokShopFulfillmentAutomation.cjs',
  'services/tiktokShopPrintServer.cjs',
  'services/tiktokOrderStockProtection.cjs',
  'services/tiktokStockSyncQueue.cjs',
];
// Saída do 3D (v1.2.874): os módulos da loja 3D saíram; esta lista é só do runtime de produto/estoque.
const productRuntimePaths = [
  'services/unitJournalServer.cjs',
  'services/unitJournalSchema.cjs',
  'services/unitTimeline.cjs',
  'services/unitTimelineServer.cjs',
  'services/unitLocation.cjs',
  'services/unitLocationServer.cjs',
  'services/saleReturnCore.cjs',
  'services/saleReturnServer.cjs',
  'services/customerSaleVisibility.cjs',
  'services/productFormDraftsServer.cjs',
  'services/print3dProductOffer.cjs',
  'services/productDeadlineRequest.cjs',
  'services/productDeadlineRequestsServer.cjs',
  'services/productStorefrontOffer.cjs',
  'services/productStorefrontOffersServer.cjs',
  'services/orderStorefront.cjs',
  'services/orderCoinRedemption.cjs',
  'services/orderCouponRedemption.cjs',
  'services/orderTotalGuard.cjs',
  'services/storefrontAuthSecurity.cjs',
  'services/customerAuthProtection.cjs',
  'services/priorityStockReservation.cjs',
  'services/productFamilyInheritance.cjs',
  'services/priorityStockDecrement.cjs',
  'services/saleStockReconciliation.cjs',
  'services/orderStockReservation.cjs',
  'services/manualStockMovement.cjs',
  'services/stockMovementRestoration.cjs',
  'services/externalStockReconciliation.cjs',
];
const companyFiscalServicePaths = [
  'services/companyFiscalCore.cjs',
  'services/companyFiscalServer.cjs',
  'services/fiscalCertificateVault.cjs',
  'services/fiscalTaxValidationCore.cjs',
  'services/accountantPortalCore.cjs',
  'services/accountantPortalServer.cjs',
  'services/accountantSaleDetails.cjs',
  'services/fiscalDocumentArchive.cjs',
  'services/fiscalNfceAccessKey.cjs',
  'services/danfeNfceCore.cjs',
  'services/fiscalNfceDanfeRead.cjs',
  'services/fiscalDocumentReviewCore.cjs',
  'services/blingFiscalImportCore.cjs',
  'services/fiscalCancellationCore.cjs',
  'services/fiscalCancellationSefaz.cjs',
  'services/fiscalCancellationAutomation.cjs',
  'services/fiscalCatalog.cjs',
  'services/fiscalTaxProfileCore.cjs',
  'services/fiscalTaxProfilesServer.cjs',
  'data/fiscal/ncm-vigente.json',
  'data/fiscal/cest-conv142.json',
];
const autoresponderEngineFiles = [
  'services/autoresponder/engine/types.js',
  'services/autoresponder/engine/state.js',
  'services/autoresponder/engine/router.js',
  'services/autoresponder/engine/fallbacks.js',
  'services/autoresponder/engine/messages.js',
  'services/autoresponder/engine/flows/delivery.js',
  'services/autoresponder/engine/flows/product-search.js',
  'services/autoresponder/engine/flows/purchase.js',
];
const adminEmail = process.env.MDV_ADMIN_EMAIL || process.env.ADMIN_EMAIL || process.env.VPS_ADMIN_EMAIL || process.env.DEFAULT_ADMIN_EMAIL;
const adminPassword = process.env.MDV_ADMIN_PASSWORD || process.env.ADMIN_PASSWORD || process.env.VPS_ADMIN_PASSWORD || process.env.DEFAULT_ADMIN_PASSWORD;
const wahaStatusServerUrl = process.env.WAHA_STATUS_SERVER_URL || 'http://127.0.0.1:18082';

if (!host || !username || (!password && !privateKey)) {
  throw new Error('Missing VPS SSH env vars');
}

const conn = new Client();

function exec(command) {
  return new Promise((resolve, reject) => {
    conn.exec(command, (err, stream) => {
      if (err) return reject(err);
      let stdout = '';
      let stderr = '';
      stream.on('data', (chunk) => { stdout += chunk.toString(); });
      stream.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
      stream.on('close', (code) => {
        if (code && code !== 0) {
          reject(new Error(`${command} failed with code ${code}: ${stderr || stdout}`));
        } else {
          resolve(stdout);
        }
      });
    });
  });
}

function upload(local, remote) {
  return new Promise((resolve, reject) => {
    conn.sftp((err, sftp) => {
      if (err) return reject(err);
      sftp.fastPut(local, remote, (uploadErr) => {
        sftp.end();
        if (uploadErr) reject(uploadErr);
        else resolve();
      });
    });
  });
}

function withSftp(callback) {
  return new Promise((resolve, reject) => {
    conn.sftp((err, sftp) => {
      if (err) return reject(err);
      callback(sftp)
        .then(resolve, reject)
        .finally(() => sftp.end());
    });
  });
}

function readRemoteText(sftp, remotePath) {
  return new Promise((resolve, reject) => {
    sftp.readFile(remotePath, 'utf8', (err, data) => {
      if (err && err.code === 2) return resolve('');
      if (err) return reject(err);
      resolve(String(data || ''));
    });
  });
}

function writeRemoteText(sftp, remotePath, content) {
  return new Promise((resolve, reject) => {
    sftp.writeFile(remotePath, content, 'utf8', (err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function quoteEnvValue(value) {
  return `"${String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function remotePathJoin(...parts) {
  return parts.join('/').replace(/\/+/g, '/');
}

async function uploadAutoresponderEngineFiles(appDir) {
  await exec(`mkdir -p ${appDir}/services/autoresponder/engine ${appDir}/services/autoresponder/engine/flows`);
  for (const relativePath of autoresponderEngineFiles) {
    await upload(path.join(__dirname, relativePath), remotePathJoin(appDir, relativePath));
    console.log(`Uploaded ${relativePath}`);
  }
}

async function uploadSignedWarrantyFiles(appDir) {
  const relativePath = 'services/signedWarrantyDocumentCore.cjs';
  await exec(`mkdir -p ${appDir}/services`);
  await upload(path.join(__dirname, relativePath), remotePathJoin(appDir, relativePath));
  console.log(`Uploaded ${relativePath}`);
}

async function uploadMobileSalesPushFiles(appDir) {
  await exec(`mkdir -p ${appDir}/services`);
  await upload(
    path.join(__dirname, mobileSalesServicePath),
    remotePathJoin(appDir, mobileSalesServicePath),
  );
  console.log(`Uploaded ${mobileSalesServicePath}`);
  await upload(
    path.join(__dirname, marketplaceSaleFinancialsPath),
    remotePathJoin(appDir, marketplaceSaleFinancialsPath),
  );
  console.log(`Uploaded ${marketplaceSaleFinancialsPath}`);
  await upload(
    path.join(__dirname, productManualCostPath),
    remotePathJoin(appDir, productManualCostPath),
  );
  console.log(`Uploaded ${productManualCostPath}`);
  await upload(
    path.join(__dirname, agentCostApiPath),
    remotePathJoin(appDir, agentCostApiPath),
  );
  console.log(`Uploaded ${agentCostApiPath}`);
  // bot-monitor-v1/bot-error-library-v1: rotas dos agentes do servidor de casa
  for (const relativePath of ['services/agentMonitorLock.cjs', 'services/botErrorLibrary.cjs', 'services/botMonitorApi.cjs']) {
    await upload(path.join(__dirname, relativePath), remotePathJoin(appDir, relativePath));
    console.log(`Uploaded ${relativePath}`);
  }
  await upload(
    path.join(__dirname, marketplaceSalesStorePath),
    remotePathJoin(appDir, marketplaceSalesStorePath),
  );
  console.log(`Uploaded ${marketplaceSalesStorePath}`);
  await upload(
    path.join(__dirname, tiktokFinanceFeesPath),
    remotePathJoin(appDir, tiktokFinanceFeesPath),
  );
  console.log(`Uploaded ${tiktokFinanceFeesPath}`);
}

async function uploadMarketingCampaignFiles(appDir) {
  await exec(`mkdir -p ${appDir}/services`);
  for (const relativePath of [marketingCampaignServicePath, 'services/marketingScenesServer.cjs', 'services/marketingSceneCore.mjs', ...metaAttendanceServicePaths, ...phonePriceListServicePaths]) {
    await upload(path.join(__dirname, relativePath), remotePathJoin(appDir, relativePath));
    console.log(`Uploaded ${relativePath}`);
  }
}

async function uploadSmartphonePhotoIntakeFiles(appDir) {
  await exec(`mkdir -p ${appDir}/services`);
  for (const relativePath of smartphonePhotoIntakeServiceFiles) {
    await upload(path.join(__dirname, relativePath), remotePathJoin(appDir, relativePath));
    console.log(`Uploaded ${relativePath}`);
  }
  // Leitor de código de barras da etiqueta (versão fixa; só instala se faltar ou mudar).
  await exec(`cd ${appDir} && (test "$(node -p \"try{JSON.parse(require('fs').readFileSync('node_modules/zxing-wasm/package.json','utf8')).version}catch(e){''}\")" = "${ZXING_WASM_VERSION}" || npm install zxing-wasm@${ZXING_WASM_VERSION} --omit=dev --no-audit --no-fund)`);
  await exec(`cd ${appDir} && node -e "require('./services/smartphoneBarcodeReader.cjs'); require('./services/smartphoneBarcodeCrossCheck.cjs')"`);
}

async function assertSmartphoneMovingAverageSchema(appDir) {
  if (!/^\/var\/www\/[a-zA-Z0-9_-]+$/.test(appDir)) throw new Error('Unexpected API target');
  const script = `require('dotenv').config({quiet:true});(async()=>{
    const db=await require('mysql2/promise').createConnection({host:process.env.DB_HOST,user:process.env.DB_USER,password:process.env.DB_PASS,database:process.env.DB_NAME});
    try {
      for(const table of ['smartphone_inventory_cost_state','smartphone_inventory_cost_events','smartphone_sale_cost_basis','unit_journal_events']) await db.query('SELECT 1 FROM '+table+' LIMIT 0');
      const [[row]]=await db.query("SELECT COUNT(*) total FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA=DATABASE() AND TRIGGER_NAME IN ('mdv_unit_journal_insert','mdv_unit_journal_update','mdv_unit_journal_delete','mdv_unit_journal_product_update','mdv_unit_journal_product_delete')");
      if(Number(row.total)!==5) throw Error('Diario de aparelhos incompleto');
    } finally {await db.end();}
  })().catch(()=>{console.error('Custo medio movel: instale e valide migrations/vps-smartphone-moving-average.sql e o diario antes de publicar a API.');process.exitCode=1;});`;
  await exec(`cd ${appDir} && node -e "eval(Buffer.from('${Buffer.from(script).toString('base64')}','base64').toString())"`);
}

async function uploadMercadoLivreFiles(appDir) {
  await exec(`mkdir -p ${appDir}/services`);
  await upload(
    path.join(__dirname, mercadoLivreServicePath),
    remotePathJoin(appDir, mercadoLivreServicePath),
  );
  console.log(`Uploaded ${mercadoLivreServicePath}`);
  await upload(path.join(__dirname, mercadoLivreListingPricePath), remotePathJoin(appDir, mercadoLivreListingPricePath));
  await upload(path.join(__dirname, mercadoLivrePublicationPath), remotePathJoin(appDir, mercadoLivrePublicationPath));
}

async function ensureRemoteFirebaseCredentials(appDir) {
  if (!firebaseServiceAccountPath) return null;
  if (!fs.existsSync(firebaseServiceAccountPath)) {
    throw new Error('FIREBASE_SERVICE_ACCOUNT_PATH does not exist');
  }
  const remoteSecretDir = `${appDir}/.secrets`;
  const remoteSecretPath = `${remoteSecretDir}/gestao-mdv-firebase.json`;
  await exec(`mkdir -p ${remoteSecretDir} && chmod 700 ${remoteSecretDir}`);
  await upload(firebaseServiceAccountPath, remoteSecretPath);
  await exec(`chmod 600 ${remoteSecretPath}`);
  console.log('Firebase service account uploaded to protected runtime directory');
  return remoteSecretPath;
}

function upsertEnv(content, entries) {
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
  const seen = new Set();
  const next = lines.map((line) => {
    const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=/);
    if (!match || !(match[1] in entries)) return line;
    seen.add(match[1]);
    return `${match[1]}=${quoteEnvValue(entries[match[1]])}`;
  });

  for (const [key, value] of Object.entries(entries)) {
    if (!seen.has(key)) next.push(`${key}=${quoteEnvValue(value)}`);
  }

  return `${next.join('\n').replace(/\n+$/, '')}\n`;
}

function readEnvValue(content, key) {
  const match = String(content || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .find((line) => line.startsWith(`${key}=`));
  if (!match) return '';
  return match
    .slice(key.length + 1)
    .trim()
    .replace(/^"|"$/g, '')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\');
}

async function ensureRemoteAdminEnv(appDir, remoteFirebaseCredentialPath = null) {
  const remoteEnv = `${appDir}/.env`;
  let wahaStatusApiKey = String(process.env.WAHA_STATUS_API_KEY || '').trim();
  if (!wahaStatusApiKey) {
    try {
      wahaStatusApiKey = String(await exec(
        "docker inspect waha_status_canary --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's/^WAHA_API_KEY=//p' | head -1"
      )).trim();
    } catch {
      // Mantem o valor remoto atual; a validacao pos-deploy acusara se a chave estiver ausente.
    }
  }
  await withSftp(async (sftp) => {
    const current = await readRemoteText(sftp, remoteEnv);
    const currentMetaEncryptionKey = readEnvValue(current, 'META_TOKEN_ENCRYPTION_KEY');
    const entries = {
      WAHA_STATUS_SERVER_URL: wahaStatusServerUrl,
      WAHA_STATUS_TIMEOUT_MS: process.env.WAHA_STATUS_TIMEOUT_MS || '90000',
      WAHA_STATUS_MEDIA_INTERVAL_MS: process.env.WAHA_STATUS_MEDIA_INTERVAL_MS || '8000',
      WHATSAPP_STATUS_STALE_SENDING_SECONDS: process.env.WHATSAPP_STATUS_STALE_SENDING_SECONDS || '120',
      META_GRAPH_API_VERSION: process.env.META_GRAPH_API_VERSION || readEnvValue(current, 'META_GRAPH_API_VERSION') || 'v25.0',
      META_OAUTH_REDIRECT_URI: process.env.META_OAUTH_REDIRECT_URI || readEnvValue(current, 'META_OAUTH_REDIRECT_URI') || 'https://api.xiaomipetrolina.com.br/integrations/meta/oauth/callback',
      META_TOKEN_ENCRYPTION_KEY: process.env.META_TOKEN_ENCRYPTION_KEY || currentMetaEncryptionKey || crypto.randomBytes(32).toString('hex'),
      BULK_IMAGE_CONCURRENCY: process.env.BULK_IMAGE_CONCURRENCY || readEnvValue(current, 'BULK_IMAGE_CONCURRENCY') || '3',
      MDV_COMPANY_FISCAL_ENABLED: '1',
      FISCAL_CERTIFICATE_MASTER_KEY: process.env.FISCAL_CERTIFICATE_MASTER_KEY || readEnvValue(current, 'FISCAL_CERTIFICATE_MASTER_KEY') || crypto.randomBytes(32).toString('hex'),
      FISCAL_CERTIFICATE_VAULT_DIR: process.env.FISCAL_CERTIFICATE_VAULT_DIR || readEnvValue(current, 'FISCAL_CERTIFICATE_VAULT_DIR') || `${appDir}/.secrets/fiscal-certificates`,
    };
    const pexelsKey = process.env.PEXELS_API_KEY || readEnvValue(current, 'PEXELS_API_KEY');
    if (pexelsKey) entries.PEXELS_API_KEY = pexelsKey;
    if (process.env.META_APP_ID) entries.META_APP_ID = process.env.META_APP_ID;
    if (process.env.META_APP_SECRET) entries.META_APP_SECRET = process.env.META_APP_SECRET;
    const googleLoginClientId = process.env.GOOGLE_LOGIN_CLIENT_ID || readEnvValue(current, 'GOOGLE_LOGIN_CLIENT_ID');
    const googleLoginClientSecret = process.env.GOOGLE_LOGIN_CLIENT_SECRET || readEnvValue(current, 'GOOGLE_LOGIN_CLIENT_SECRET');
    const googleLoginRedirectUri = process.env.GOOGLE_LOGIN_REDIRECT_URI
      || readEnvValue(current, 'GOOGLE_LOGIN_REDIRECT_URI')
      || 'https://api.xiaomipetrolina.com.br/auth/google/callback';
    if (googleLoginClientId) entries.GOOGLE_LOGIN_CLIENT_ID = googleLoginClientId;
    if (googleLoginClientSecret) entries.GOOGLE_LOGIN_CLIENT_SECRET = googleLoginClientSecret;
    entries.GOOGLE_LOGIN_REDIRECT_URI = googleLoginRedirectUri;
    if (wahaStatusApiKey) entries.WAHA_STATUS_API_KEY = wahaStatusApiKey;
    entries.WAHA_STATUS_SESSION = process.env.WAHA_STATUS_SESSION || 'statusloja-wpp';
    if (adminEmail && adminPassword) {
      entries.MDV_ADMIN_EMAIL = adminEmail;
      entries.MDV_ADMIN_PASSWORD = adminPassword;
    }
    if (remoteFirebaseCredentialPath) {
      entries.FIREBASE_SERVICE_ACCOUNT_PATH = remoteFirebaseCredentialPath;
    }
    const next = upsertEnv(current, entries);
    await writeRemoteText(sftp, remoteEnv, next);
    const requiredMetaKeys = [
      'META_GRAPH_API_VERSION',
      'META_APP_ID',
      'META_APP_SECRET',
      'META_OAUTH_REDIRECT_URI',
      'META_TOKEN_ENCRYPTION_KEY',
    ];
    const missingMetaKeys = requiredMetaKeys.filter((key) => !readEnvValue(next, key));
    console.log(missingMetaKeys.length
      ? `Meta runtime configuration pending: ${missingMetaKeys.join(', ')}`
      : 'Meta runtime configuration ready');
    const missingGoogleLoginKeys = ['GOOGLE_LOGIN_CLIENT_ID', 'GOOGLE_LOGIN_CLIENT_SECRET', 'GOOGLE_LOGIN_REDIRECT_URI']
      .filter((key) => !readEnvValue(next, key));
    console.log(missingGoogleLoginKeys.length
      ? `Google customer login configuration pending: ${missingGoogleLoginKeys.join(', ')}`
      : 'Google customer login configuration ready');
  });
  console.log(`Remote runtime env synced at ${remoteEnv}`);
}

async function ensureRemoteMediaDocumentDependencies(appDir) {
  const checkCommand = `cd ${appDir} && node -e "require.resolve('sharp'); require.resolve('pdf-lib'); require.resolve('ffmpeg-static')"`;
  try {
    await exec(checkCommand);
    console.log('Remote image, video and PDF dependencies already available');
    return;
  } catch {
    console.log('Installing remote image, video and PDF dependencies');
  }

  await exec(`cd ${appDir} && npm install sharp pdf-lib ffmpeg-static@5.3.0 --omit=dev`);
}

async function ensureRemoteMobileSalesDependencies(appDir) {
  try {
    await exec(`cd ${appDir} && node -e "require.resolve('firebase-admin')"`);
    console.log('Remote Firebase Admin dependency already available');
    return;
  } catch {
    console.log('Installing remote Firebase Admin dependency');
  }
  await exec(`cd ${appDir} && npm install firebase-admin@13.10.0 --omit=dev`);
}

async function ensureRemoteFiscalDependencies(appDir) {
  try {
    await exec(`cd ${appDir} && node -e "require.resolve('node-forge'); require.resolve('xml-crypto'); require.resolve('@xmldom/xmldom'); require.resolve('@alexssmusica/node-pdf-nfe')"`);
  } catch {
    await exec(`cd ${appDir} && npm install node-forge@1.4.0 xml-crypto@6.3.1 @xmldom/xmldom@0.9.12 @alexssmusica/node-pdf-nfe@1.2.24 --omit=dev`);
  }
  await exec(`mkdir -p ${appDir}/.secrets/fiscal-certificates && chmod 700 ${appDir}/.secrets ${appDir}/.secrets/fiscal-certificates`);
  console.log('Remote fiscal certificate vault dependency and directory ready');
}

async function applyCompanyFiscalMigration({ appDir, apiProc }) {
  if (apiProc.name !== 'mdv-api' || appDir !== '/var/www/mdv-api') throw new Error('Unexpected API target');
  const migrationPaths = ['migrations/020_company_fiscal_profiles.sql', 'migrations/021_company_fiscal_tax_validation.sql', 'migrations/022_accountant_portal.sql', 'migrations/023_accountant_customer_collation.sql', 'migrations/024_fiscal_document_review.sql', 'migrations/027_fiscal_document_xml_archive.sql', 'migrations/028_fiscal_tax_profiles.sql'];
  await exec(`mkdir -p ${appDir}/migrations`);
  for (const migrationPath of migrationPaths) await upload(path.join(__dirname, migrationPath), remotePathJoin(appDir, migrationPath));
  const source = `
    const fs = require('fs'); require('dotenv').config();
    (async () => {
      const db = await require('mysql2/promise').createConnection({host:process.env.DB_HOST,user:process.env.DB_USER,password:process.env.DB_PASS,database:process.env.DB_NAME,multipleStatements:true});
      for (const migrationPath of ${JSON.stringify(['migrations/020_company_fiscal_profiles.sql', 'migrations/021_company_fiscal_tax_validation.sql', 'migrations/022_accountant_portal.sql', 'migrations/023_accountant_customer_collation.sql', 'migrations/024_fiscal_document_review.sql', 'migrations/027_fiscal_document_xml_archive.sql', 'migrations/028_fiscal_tax_profiles.sql'])}) {
        const sql=fs.readFileSync(migrationPath,'utf8').replace(/--[^\\n]*/g,'');
        for (const statement of sql.split(';').map(value=>value.trim()).filter(Boolean)) await db.query(statement);
      }
      const expected=['company_fiscal_profiles','company_fiscal_events','company_certificate_settings','company_fiscal_tax_validations','company_accountant_access','company_fiscal_documents','company_fiscal_sale_reconciliations','company_fiscal_document_reviews','company_fiscal_tax_profiles','product_fiscal_settings'];
      for (const table of expected) { const [rows]=await db.query('SHOW TABLES LIKE ?',[table]); if(!rows.length) throw new Error('Missing table '+table); }
      const [columns]=await db.query("SHOW COLUMNS FROM company_certificate_settings LIKE 'fingerprint_sha256'"); if(!columns.length) throw new Error('Certificate metadata columns missing');
      const [accountantColumns]=await db.query("SHOW FULL COLUMNS FROM company_accountant_access LIKE 'customer_id'"); if(!accountantColumns.length || accountantColumns[0].Collation!=='utf8mb4_unicode_ci') throw new Error('Accountant customer ID collation mismatch');
      console.log('Company fiscal migration applied and validated.'); await db.end();
    })().catch(error=>{console.error(error.message);process.exit(1)});
  `;
  const encoded = Buffer.from(source).toString('base64');
  console.log((await exec(`cd ${appDir} && node -e "eval(Buffer.from('${encoded}','base64').toString())"`)).trim());
}

async function deployCompanyFiscalOnly(appDir, apiProc) {
  if (apiProc.name !== 'mdv-api' || appDir !== '/var/www/mdv-api') throw new Error('Unexpected API target');
  const backupDir = `${appDir}/backups/company-fiscal-${Date.now()}`;
  await exec(`mkdir -p ${backupDir} ${appDir}/services ${appDir}/data/fiscal`);
  for (const file of companyFiscalServicePaths) {
    await exec(`if test -f ${appDir}/${file}; then cp -p ${appDir}/${file} ${backupDir}/${path.basename(file)}; fi`);
    await upload(path.join(__dirname, file), remotePathJoin(appDir, file));
  }
  await applyCompanyFiscalMigration({ appDir, apiProc });
  await ensureRemoteAdminEnv(appDir);
  await ensureRemoteFiscalDependencies(appDir);
  const patchSource = `
    const fs=require('fs');
    for(const file of ['server.js','vps_server.js','vps_server.cjs']){
      const target='${appDir}/'+file; let source=fs.readFileSync(target,'utf8');
      const route="require('./services/companyFiscalServer.cjs').registerCompanyFiscalRoutes(fastify, { pool, getBearerAuthContext: getVpsBearerAuthContext });";
      if(!source.includes(route)){
        const anchor="require('./services/centralPrintingServer.cjs').registerCentralPrintingRoutes(fastify, { pool, getBearerAuthContext: getVpsBearerAuthContext });";
        if(!source.includes(anchor)) throw new Error('Company fiscal route anchor missing in '+file);
        fs.copyFileSync(target,'${backupDir}/'+file); source=source.replace(anchor,anchor+'\\n'+route); fs.writeFileSync(target,source);
      }
    }
  `;
  const encoded = Buffer.from(patchSource).toString('base64');
  await exec(`node -e "eval(Buffer.from('${encoded}','base64').toString())"`);
  await exec(`node --check ${appDir}/services/companyFiscalServer.cjs && node --check ${appDir}/services/fiscalCertificateVault.cjs && node --check ${appDir}/services/fiscalTaxValidationCore.cjs && node --check ${appDir}/services/accountantPortalCore.cjs && node --check ${appDir}/services/accountantPortalServer.cjs && node --check ${appDir}/services/fiscalDocumentReviewCore.cjs && node --check ${appDir}/services/blingFiscalImportCore.cjs && node --check ${appDir}/services/fiscalCancellationCore.cjs && node --check ${appDir}/services/fiscalCancellationSefaz.cjs && node --check ${appDir}/services/fiscalCancellationAutomation.cjs && node --check ${appDir}/vps_server.js && node --check ${appDir}/vps_server.cjs`);
  console.log((await exec(`pm2 restart ${apiProc.name} --update-env`)).trim());
  console.log(`Company fiscal backup: ${backupDir}`);
}

async function applyMarketingScenesMigration({ appDir, apiProc, exec, upload, root }) {
  if (apiProc.name !== 'mdv-api' || appDir !== '/var/www/mdv-api') {
    throw new Error('Unexpected API target');
  }

  const migrationPath = 'migrations/20260914_marketing_scene_library.sql';
  await exec(`mkdir -p ${appDir}/migrations`);
  await upload(path.join(root, migrationPath), remotePathJoin(appDir, migrationPath));

  const source = `
    const fs = require('fs');
    require('dotenv').config();
    (async () => {
      const db = await require('mysql2/promise').createConnection({
        host: process.env.DB_HOST,
        user: process.env.DB_USER,
        password: process.env.DB_PASS,
        database: process.env.DB_NAME,
      });
      const sql = fs.readFileSync('${migrationPath}', 'utf8');
      for (const statement of sql.split(';').map((item) => item.trim()).filter(Boolean)) {
        await db.query(statement);
      }
      const expected = [
        'marketing_scene_backgrounds',
        'marketing_scene_cache',
        'marketing_scene_selections',
        'marketing_scene_jobs',
      ];
      const [rows] = await db.query("SHOW TABLES LIKE 'marketing_scene_%'");
      const names = new Set(rows.map((row) => Object.values(row)[0]));
      const missing = expected.filter((name) => !names.has(name));
      if (missing.length) throw new Error('Migration table validation failed: ' + missing.join(', '));
      console.log('Marketing scenes migration applied; tables=' + expected.length);
      await db.end();
    })().catch((error) => { console.error(error.message); process.exit(1); });
  `;
  const encoded = Buffer.from(source).toString('base64');
  console.log((await exec(`cd ${appDir} && node -e "eval(Buffer.from('${encoded}','base64').toString())"`)).trim());
}

// deploy-flag-guard-v1 (09/12/2026): opção desconhecida (ex.: --marketplace-stock-check-only, que não existe) caía no deploy COMPLETO,
// que sobe o server.js do git no lugar do de produção (perde os blocos que só existem lá). Agora: opção que este arquivo não conhece = erro.
// Deploy completo de propósito: sem nenhuma opção, ou com --full-deploy-confirmado.
function conferirOpcoes(argv = process.argv.slice(2), fonte = fs.readFileSync(__filename, 'utf8')) {
  const conhecidas = new Set([...fonte.matchAll(/process\.argv\.includes\('(--[a-z0-9-]+)'\)/g)].map((m) => m[1]));
  conhecidas.add('--full-deploy-confirmado');
  const desconhecidas = argv.filter((a) => a.startsWith('--') && !conhecidas.has(a.split('=')[0]));
  if (desconhecidas.length) throw new Error(`Opção desconhecida: ${desconhecidas.join(', ')}. Nada foi publicado (opção desconhecida faria o deploy completo).`);
}
module.exports.conferirOpcoes = conferirOpcoes;
async function main() {
  conferirOpcoes();
  await new Promise((resolve, reject) => {
    conn.on('ready', resolve);
    conn.on('error', reject);
    conn.connect({ host, port: 22, username, password, privateKey, readyTimeout: 20000 });
  });

  const pm2Raw = await exec('pm2 jlist');
  const pm2List = JSON.parse(pm2Raw);
  const apiProc = pm2List.find((p) =>
    String(p.pm2_env?.pm_exec_path || '').includes('server')
    || String(p.name || '').includes('api')
    || String(p.name || '').includes('vps')
  );
  if (!apiProc) throw new Error('Unable to locate target PM2 app');

  const appDir = apiProc.pm2_env.pm_cwd;
  if (process.argv.includes('--whatsapp-status-only')) {
    if (apiProc.name !== 'mdv-api' || appDir !== '/var/www/mdv-api') throw new Error('Unexpected API target');
    const backupDir = `${appDir}/backups/whatsapp-status-${Date.now()}`;
    const files = ['services/whatsappStatusHealth.cjs', 'services/whatsappStatusSender.cjs', 'services/whatsappStatusReconcile.cjs'];
    await exec(`mkdir -p ${backupDir} ${appDir}/services && chmod 700 ${backupDir}`);
    for (const file of files) {
      await exec(`if test -f ${appDir}/${file}; then cp ${appDir}/${file} ${backupDir}/${path.basename(file)}; chmod 600 ${backupDir}/${path.basename(file)}; fi`);
      await upload(path.join(__dirname, file), remotePathJoin(appDir, file));
      await exec(`node --check ${appDir}/${file}`);
    }
    // This path deliberately never calls the full deployment's env/credential writers.
    avisoManutencao.iniciarAteSair('mdv-api', { motivo: 'deploy da API (deploy-vps-server-only.cjs)' });
    console.log((await exec('pm2 restart mdv-api')).trim());
    console.log(`WhatsApp Status backup: ${backupDir}`);
    conn.end(); return;
  }
  if (process.argv.includes('--unit-visibility-only') || process.argv.includes('--unit-visibility-check')) {
    await require('./scripts/deploy-unit-visibility.cjs').deploy({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--unit-visibility-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--shopee-filelink-only') || process.argv.includes('--shopee-filelink-check')) {
    await require('./scripts/deploy-shopee-filelink.cjs').deploy({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--shopee-filelink-check'),
    });
    conn.end(); return;
  }
  // Saída do 3D (v1.2.872): os modos --product-drafts-only e --product-registration-only (ligados ao cadastro 3D) saíram.
  if (process.argv.includes('--catalog-title-upload-only') || process.argv.includes('--catalog-title-upload-check')) {
    await require('./scripts/deploy-catalog-title-upload.cjs').deployCatalogTitleUpload({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--catalog-title-upload-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--model-name-only') || process.argv.includes('--model-name-check')) {
    await require('./scripts/deploy-model-specs.cjs').deployModelName({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--model-name-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--model-specs-only') || process.argv.includes('--model-specs-check')) {
    await require('./scripts/deploy-model-specs.cjs').deployModelSpecs({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--model-specs-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--stock-restoration-family-only') || process.argv.includes('--stock-restoration-family-check')) {
    await require('./scripts/deploy-stock-restoration-family.cjs').deployStockRestorationFamily({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--stock-restoration-family-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--catalog-sale-atomic-only') || process.argv.includes('--catalog-sale-atomic-check')) {
    await require('./scripts/deploy-catalog-sale-atomic.cjs').deployCatalogSaleAtomic({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--catalog-sale-atomic-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--meta-catalog-feed-only') || process.argv.includes('--meta-catalog-feed-check')) {
    await require('./scripts/deploy-meta-catalog-feed.cjs').deployMetaCatalogFeed({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--meta-catalog-feed-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--seo-soft-404-only') || process.argv.includes('--seo-soft-404-check')) {
    await require('./scripts/deploy-seo-soft-404.cjs').deploySeoSoft404({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--seo-soft-404-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--product-auto-sku-only') || process.argv.includes('--product-auto-sku-check')) {
    await require('./scripts/deploy-product-auto-sku.cjs').deployProductAutoSku({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--product-auto-sku-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--unit-read-privacy-only') || process.argv.includes('--unit-read-privacy-check')) {
    await require('./scripts/deploy-unit-read-privacy.cjs').deployUnitReadPrivacy({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--unit-read-privacy-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--product-read-privacy-only') || process.argv.includes('--product-read-privacy-check')) {
    await require('./scripts/deploy-product-read-privacy.cjs').deployProductReadPrivacy({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--product-read-privacy-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--catalog-sections-only') || process.argv.includes('--catalog-sections-check')) {
    await require('./scripts/deploy-catalog-sections.cjs').deployCatalogSections({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--catalog-sections-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--parent-public-link-only') || process.argv.includes('--parent-public-link-check')) {
    await require('./scripts/deploy-parent-public-link.cjs').deployParentPublicLink({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--parent-public-link-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--n8n-payjoy-state-only') || process.argv.includes('--n8n-payjoy-state-check')) {
    await require('./scripts/deploy-n8n-payjoy-state.cjs').deployPayjoyState({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--n8n-payjoy-state-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--company-settings-bot-only') || process.argv.includes('--company-settings-bot-check')) {
    await require('./scripts/deploy-company-settings-bot.cjs').deployCompanySettingsBot({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--company-settings-bot-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--bling-refresh-safe-only') || process.argv.includes('--bling-refresh-safe-check')) {
    await require('./scripts/deploy-bling-refresh-safe.cjs').deployBlingRefreshSafe({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--bling-refresh-safe-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--bling-connection-health-only') || process.argv.includes('--bling-connection-health-check')) {
    await require('./scripts/deploy-bling-connection-health.cjs').deployBlingConnectionHealth({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--bling-connection-health-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--system-status-only') || process.argv.includes('--system-status-check')) {
    await require('./scripts/deploy-system-status.cjs').deploySystemStatus({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      checkOnly: process.argv.includes('--system-status-check'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--unit-status-schema-only')) {
    await require('./scripts/deploy-unit-visibility-schema.cjs')({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--bling-nfe-launch-guard-only')) {
    await require('./scripts/deploy-bling-nfe-launch-guard.cjs').deployBlingNfeLaunchGuard({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--evolution-webhook-relay-only')) {
    await require('./scripts/deploy-evolution-webhook-relay.cjs').deployEvolutionWebhookRelay({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--promo-campaign-only')) {
    await require('./scripts/deploy-promo-campaign.cjs').deployPromoCampaign({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--phone-price-list-only') || process.argv.includes('--dynamic-price-tables-only')) {
    await require('./scripts/deploy-phone-price-list.cjs').deployPhonePriceList({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
      dynamicTables: process.argv.includes('--dynamic-price-tables-only'),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--pdv-stock-recovery-only')) {
    await require('./scripts/deploy-pdv-stock-recovery.cjs')({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--families-units-only')) {
    await require('./scripts/deploy-families-units.cjs')({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--bling-acquisition-cost-only')) {
    await require('./scripts/deploy-bling-acquisition-cost.cjs')({ appDir, apiProc, exec, root: __dirname,
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--unit-journal-only') || process.argv.includes('--unit-journal-check')) {
    await require('./scripts/deploy-unit-journal.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--unit-journal-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--product-materials-only') || process.argv.includes('--product-materials-check')) {
    await require('./scripts/deploy-product-materials.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--product-materials-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // shopee-kit-stock-skip-v1: estoque do Bling não vai para anúncio "Kit" da Shopee (o estoque vem do avulso); vira "pulado: kit"
  if (process.argv.includes('--shopee-kit-stock-only') || process.argv.includes('--shopee-kit-stock-check')) {
    await require('./scripts/deploy-shopee-kit-stock.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--shopee-kit-stock-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // entry-family-sku-v1: Entrada usa o padrão de SKU da família (módulos, sem patch no server.js)
  if (process.argv.includes('--entry-family-sku-only') || process.argv.includes('--entry-family-sku-check')) {
    await require('./scripts/deploy-entry-family-sku.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--entry-family-sku-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // product-archive-v1: status 'archived' (ENUM) + rotas Arquivar/Desarquivar de produto
  if (process.argv.includes('--product-archive-only') || process.argv.includes('--product-archive-check')) {
    await require('./scripts/deploy-product-archive.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--product-archive-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // product-video-exists-v1: GET /check-video-url (HEAD com cache no CDN de vídeos) para o botão VÍDEO do site
  if (process.argv.includes('--product-video-exists-only') || process.argv.includes('--product-video-exists-check')) {
    await require('./scripts/deploy-product-video-exists.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--product-video-exists-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // variation-color-change-v1: trocar a cor de uma variação atualiza nome/slug/fotos e bloqueia a segunda variação igual na família
  if (process.argv.includes('--variation-color-change-only') || process.argv.includes('--variation-color-change-check')) {
    await require('./scripts/deploy-variation-color-change.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--variation-color-change-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // ficha-ptbr-descricao-v1: descrição longa grava "Tipo-C" (só esse termo), produto e modelo
  if (process.argv.includes('--ficha-ptbr-descricao-only') || process.argv.includes('--ficha-ptbr-descricao-check')) {
    await require('./scripts/deploy-ficha-ptbr-descricao.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--ficha-ptbr-descricao-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // ficha-ptbr-v1: ficha grava em pt-BR (dicionário services/fichaPtBr.cjs em POST/PUT /models e na gravação de produto; IA pede pt-BR)
  if (process.argv.includes('--ficha-ptbr-only') || process.argv.includes('--ficha-ptbr-check')) {
    await require('./scripts/deploy-ficha-ptbr.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--ficha-ptbr-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // vitor-verificacao-v1: Estela confere kit pela composição do Bling e passa pelo Vítor (painel do CCE) antes do WhatsApp
  if (process.argv.includes('--vitor-only') || process.argv.includes('--vitor-check')) {
    await require('./scripts/deploy-vitor-verificacao.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--vitor-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // stock-auditor-v1: Estela do Estoque (auditor de estoque, só enxerga e propõe) + grupo próprio no WhatsApp
  if (process.argv.includes('--stock-auditor-only') || process.argv.includes('--stock-auditor-check')) {
    await require('./scripts/deploy-stock-auditor.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--stock-auditor-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--marketplace-group-only') || process.argv.includes('--marketplace-group-check')) {
    await require('./scripts/deploy-marketplace-group.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--marketplace-group-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // receipt-feed-v1: rota só de leitura para as vias extras da ZJ-9200 do CCE
  if (process.argv.includes('--receipt-feed-only') || process.argv.includes('--receipt-feed-check')) {
    await require('./scripts/deploy-receipt-feed.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--receipt-feed-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // admin-password-preserved-v1: bootstrap do admin não sobrescreve a senha de login que já existe
  if (process.argv.includes('--admin-password-preserved-only') || process.argv.includes('--admin-password-preserved-check')) {
    await require('./scripts/deploy-admin-password-preserved.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--admin-password-preserved-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // marketplace-stock-check-v1: Miguel do Mercado (estoque dos anúncios dos marketplaces, só leitura)
  if (process.argv.includes('--miguel-only') || process.argv.includes('--miguel-check')) {
    await require('./scripts/deploy-marketplace-stock-check.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--miguel-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // marketplace-stock-autofix-v1: Miguel acerta sozinho o estoque dos anúncios em todas as lojas conectadas
  if (process.argv.includes('--stock-autofix-only') || process.argv.includes('--stock-autofix-check')) {
    await require('./scripts/deploy-marketplace-stock-autofix.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--stock-autofix-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // agents-daily-report-v1: rota só de leitura do relatório diário dos agentes (Marta e Estela)
  if (process.argv.includes('--agents-report-only') || process.argv.includes('--agents-report-check')) {
    await require('./scripts/deploy-agents-report.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--agents-report-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // debt-reminders-live-v1: liga o envio de verdade do lembrete de parcela no cron-dispatcher (rota manual continua simulando).
  if (process.argv.includes('--debt-reminders-live-only') || process.argv.includes('--debt-reminders-live-check')) {
    await require('./scripts/deploy-debt-reminders-live.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--debt-reminders-live-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // debt-pix-no-fee-v1: Pix da parcela sem taxa para o cliente (a loja absorve); cartão continua com a taxa.
  if (process.argv.includes('--debt-pix-no-fee-only') || process.argv.includes('--debt-pix-no-fee-check')) {
    await require('./scripts/deploy-debt-pix-no-fee.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--debt-pix-no-fee-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // debt-reminder-3x-v1: lembrete de parcela 3x (antes/dia/depois), 08h-19h59, texto novo, link Pix. Envio continua em dry-run.
  if (process.argv.includes('--debt-reminders-only') || process.argv.includes('--debt-reminders-check')) {
    await require('./scripts/deploy-debt-reminders-3x.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--debt-reminders-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // agent-sales-today-v1: rota só de leitura das vendas do dia por canal (escritório dos agentes)
  if (process.argv.includes('--sales-today-only') || process.argv.includes('--sales-today-check')) {
    await require('./scripts/deploy-agent-sales-today.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--sales-today-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // agent-ml-draft-v1: rotas do monitor ML da equipe de anúncios (só leitura e /items/validate; nunca publica)
  if (process.argv.includes('--agent-ml-draft-only') || process.argv.includes('--agent-ml-draft-check')) {
    await require('./scripts/deploy-agent-ml-draft.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--agent-ml-draft-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // imagens-complementares-v1: imagens complementares dos anúncios do ML (/admin/imagens-complementares*, /agent/monitor/imagens-complementares)
  // + insumosEnvio.cjs (insumos-nome-v1 e insumos-medidas-v1: nome editável, medidas, envelope, caixa automática pelo tamanho)
  if (process.argv.includes('--imagens-complementares-only') || process.argv.includes('--imagens-complementares-check')) {
    await require('./scripts/deploy-imagens-complementares.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--imagens-complementares-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // brand-warranty-phone-v1: garantia da marca só para celulares e tablets (brands.warranty_days_phone; /brands + consultas da garantia)
  if (process.argv.includes('--brand-warranty-phone-only') || process.argv.includes('--brand-warranty-phone-check')) {
    await require('./scripts/deploy-brand-warranty-phone.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--brand-warranty-phone-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // conferencia-celulares-v1: lista de conferência de celulares/tablets da Estela (GET /agent/monitor/estoque/celulares-conferencia, só leitura)
  if (process.argv.includes('--conferencia-celulares-only') || process.argv.includes('--conferencia-celulares-check')) {
    await require('./scripts/deploy-conferencia-celulares.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--conferencia-celulares-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // agent-reajuste-v1: reajuste de preços do Paulo (/agent/monitor/reajuste/*; validar | aplicar com travas na API)
  if (process.argv.includes('--agent-reajuste-only') || process.argv.includes('--agent-reajuste-check')) {
    await require('./scripts/deploy-agent-reajuste.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--agent-reajuste-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // agent-taxas-v1: tabela "Taxas por canal" para a Tânia das Taxas (/agent/monitor/taxas*, gravação com histórico, repasses reais)
  if (process.argv.includes('--agent-taxas-only') || process.argv.includes('--agent-taxas-check')) {
    await require('./scripts/deploy-agent-taxas.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--agent-taxas-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // kits-auto-v1: sugestões de kit (GET /agent/monitor/kits/sugestoes, só leitura) para a rotina de kits do painel do CCE
  // ncm-auto-v1 (09/12/2026): NCM de película/capa fora do tipo corrigido no Bling e no MdV
  if (process.argv.includes('--bling-links-only') || process.argv.includes('--bling-links-check')) {
    await require('./scripts/deploy-bling-links.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--bling-links-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--ncm-auto-only') || process.argv.includes('--ncm-auto-check')) {
    await require('./scripts/deploy-ncm-auto.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--ncm-auto-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // visibilidade-familia-v1 (13/12/2026): ocultar o pai no admin oculta as variações
  if (process.argv.includes('--visibilidade-familia-only') || process.argv.includes('--visibilidade-familia-check')) {
    await require('./scripts/deploy-visibilidade-familia.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--visibilidade-familia-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // pre-cadastro-v1 (13/12/2026): produto novo de nota de compra → Bling inativo, sem estoque (aguardando conferência)
  if (process.argv.includes('--pre-cadastro-only') || process.argv.includes('--pre-cadastro-check')) {
    await require('./scripts/deploy-pre-cadastro.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--pre-cadastro-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // agent-tiktok-v1 (16/12/2026): rotas da equipe de anúncios para o TikTok Shop
  if (process.argv.includes('--agent-tiktok-only') || process.argv.includes('--agent-tiktok-check')) {
    await require('./scripts/deploy-agent-tiktok.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--agent-tiktok-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // cores-novas-v1 (30/12/2026): cor nova de família já anunciada entra sozinha na Shopee, no ML e no TikTok
  if (process.argv.includes('--cores-novas-only') || process.argv.includes('--cores-novas-check')) {
    await require('./scripts/deploy-cores-novas.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--cores-novas-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // agent-shopee-v1 (09/12/2026): rotas da equipe de anúncios para a Shopee (as duas contas)
  if (process.argv.includes('--agent-shopee-only') || process.argv.includes('--agent-shopee-check')) {
    await require('./scripts/deploy-agent-shopee.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--agent-shopee-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // combos-auto-v1 (09/12/2026): Cora dos Combos (película + capa) — sugestões, foto principal e composição no Bling
  // seo-gsc-v1: Search Console do MdV para o painel (Ramon do Ranking)
  if (process.argv.includes('--seo-gsc-only') || process.argv.includes('--seo-gsc-check')) {
    await require('./scripts/deploy-seo-gsc.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--seo-gsc-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // admin-notificacoes-v1: sino de notificações do admin
  if (process.argv.includes('--admin-notificacoes-only') || process.argv.includes('--admin-notificacoes-check')) {
    await require('./scripts/deploy-admin-notificacoes.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--admin-notificacoes-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // preco-monitor-v1: acompanhamento de preços
  // shopee-envio-v1: Entrega Direta da Shopee em destaque
  if (process.argv.includes('--shopee-envio-only') || process.argv.includes('--shopee-envio-check')) {
    await require('./scripts/deploy-shopee-envio.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--shopee-envio-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // video-do-pai-v1: variação sem vídeo mostra o do produto pai
  if (process.argv.includes('--video-do-pai-only') || process.argv.includes('--video-do-pai-check')) {
    await require('./scripts/deploy-video-do-pai.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--video-do-pai-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // loja-unica-v1: uma só Loja Principal, sem cópia por empresa
  if (process.argv.includes('--loja-unica-only') || process.argv.includes('--loja-unica-check')) {
    await require('./scripts/deploy-loja-unica.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--loja-unica-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // bancada-nota-pendente-v1: pedido sem nota fiscal aparece identificado na Bancada
  if (process.argv.includes('--bancada-nota-pendente-only') || process.argv.includes('--bancada-nota-pendente-check')) {
    await require('./scripts/deploy-bancada-nota-pendente.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--bancada-nota-pendente-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // origem-bancada-v1: histórico de estoque mostra "Bancada" como origem
  if (process.argv.includes('--origem-bancada-only') || process.argv.includes('--origem-bancada-check')) {
    await require('./scripts/deploy-origem-bancada.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--origem-bancada-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // status-agente-v1: Status do WhatsApp postado pelo agente do CCE (celular POCO)
  if (process.argv.includes('--status-agente-only') || process.argv.includes('--status-agente-check')) {
    await require('./scripts/deploy-status-agente.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--status-agente-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--preco-monitor-only') || process.argv.includes('--preco-monitor-check')) {
    await require('./scripts/deploy-preco-monitor.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--preco-monitor-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // ean-bling-v1: "Conferir EAN no Bling" na etiqueta
  if (process.argv.includes('--ean-bling-only') || process.argv.includes('--ean-bling-check')) {
    await require('./scripts/deploy-ean-bling.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--ean-bling-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // catalog-bot-list-v1: "Enviar ao cliente pelo bot" do site pede a lista ao robô
  if (process.argv.includes('--catalog-bot-list-only') || process.argv.includes('--catalog-bot-list-check')) {
    await require('./scripts/deploy-catalog-bot-list.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--catalog-bot-list-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // brand-order-v1: ordem única das marcas nas listas para clientes
  if (process.argv.includes('--brand-order-only') || process.argv.includes('--brand-order-check')) {
    await require('./scripts/deploy-brand-order.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--brand-order-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // vendas-feed-v1: vendas pagas de todos os canais para o Repor vendas da cotação
  if (process.argv.includes('--vendas-feed-only') || process.argv.includes('--vendas-feed-check')) {
    await require('./scripts/deploy-vendas-feed.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--vendas-feed-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // nfe-cancel-feed-v1: NF-e autorizada com pedido cancelado (o painel cancela pelo site do Bling)
  if (process.argv.includes('--nfe-cancel-feed-only') || process.argv.includes('--nfe-cancel-feed-check')) {
    await require('./scripts/deploy-nfe-cancel-feed.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--nfe-cancel-feed-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // seo-meta-v1: equipe de SEO do painel (título e descrição do Google)
  if (process.argv.includes('--seo-meta-only') || process.argv.includes('--seo-meta-check')) {
    await require('./scripts/deploy-seo-meta.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--seo-meta-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // combos-familia-v1: PUT do Bling para a Cora (cor nova vira variação do pai da família) + kit de cores na Shopee
  if (process.argv.includes('--combos-familia-only') || process.argv.includes('--combos-familia-check')) {
    await require('./scripts/deploy-combos-familia.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--combos-familia-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--combos-auto-only') || process.argv.includes('--combos-auto-check')) {
    await require('./scripts/deploy-combos-auto.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--combos-auto-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--compra-sem-conta-only') || process.argv.includes('--compra-sem-conta-check')) {
    await require('./scripts/deploy-compra-sem-conta.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--compra-sem-conta-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--pedido-imei-only') || process.argv.includes('--pedido-imei-check')) {
    await require('./scripts/deploy-pedido-imei.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--pedido-imei-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--nao-postar-pilhas-only') || process.argv.includes('--nao-postar-pilhas-check')) {
    await require('./scripts/deploy-nao-postar-pilhas.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--nao-postar-pilhas-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--kits-auto-only') || process.argv.includes('--kits-auto-check')) {
    await require('./scripts/deploy-kits-auto.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--kits-auto-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // insumos-envio-v1: insumos e custo de envio no MdV (/admin/insumos*, /agent/monitor/insumos)
  if (process.argv.includes('--insumos-envio-only') || process.argv.includes('--insumos-envio-check')) {
    await require('./scripts/deploy-insumos-envio.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--insumos-envio-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // marketplace-returns-v1: devolução pelo QR da etiqueta (/admin/devolucoes/*) + Shopee PF cancelada depois de enviada espera o pacote
  if (process.argv.includes('--marketplace-returns-only') || process.argv.includes('--marketplace-returns-check')) {
    await require('./scripts/deploy-marketplace-returns.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--marketplace-returns-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--shopee-g-stock-only') || process.argv.includes('--shopee-g-stock-check')) {
    await require('./scripts/deploy-shopee-g-stock.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--shopee-g-stock-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--marketplace-stock-resync-only') || process.argv.includes('--marketplace-stock-resync-check')) {
    await require('./scripts/deploy-marketplace-stock-resync.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--marketplace-stock-resync-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--marketplace-auto-link-only') || process.argv.includes('--marketplace-auto-link-check')) {
    await require('./scripts/deploy-marketplace-auto-link.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--marketplace-auto-link-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // sale-duplicate-guard-v1: trava de venda duplicada (mesma chave, mesmo aparelho) e aviso de venda parecida
  if (process.argv.includes('--sale-duplicate-guard-only') || process.argv.includes('--sale-duplicate-guard-check')) {
    await require('./scripts/deploy-sale-duplicate-guard.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--sale-duplicate-guard-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // phone-bling-sync-v1: MdV -> Bling do saldo de celulares (simulação até MDV_PHONE_BLING_SYNC=live) e trava de eco do webhook
  if (process.argv.includes('--phone-bling-sync-only') || process.argv.includes('--phone-bling-sync-check')) {
    await require('./scripts/deploy-phone-bling-sync.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--phone-bling-sync-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // stock-write-off-v2: baixa de celular só no MdV (enum written_off com backup) e devolução sem entrada de celular no Bling
  if (process.argv.includes('--stock-write-offs-v2-only') || process.argv.includes('--stock-write-offs-v2-check')) {
    await require('./scripts/deploy-stock-write-offs-v2.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--stock-write-offs-v2-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--stock-write-offs-only') || process.argv.includes('--stock-write-offs-check')) {
    await require('./scripts/deploy-stock-write-offs.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--stock-write-offs-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--bling-stock-inbox-only') || process.argv.includes('--bling-stock-inbox-check')) {
    await require('./scripts/deploy-bling-stock-inbox.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--bling-stock-inbox-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // cancel-after-print-v1: pedido cancelado depois da etiqueta impressa (impressão, Marta e proposta de estoque)
  if (process.argv.includes('--cancel-after-print-only') || process.argv.includes('--cancel-after-print-check')) {
    await require('./scripts/deploy-cancel-after-print.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--cancel-after-print-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--marketplace-cancel-stock-only') || process.argv.includes('--marketplace-cancel-stock-check')) {
    await require('./scripts/deploy-marketplace-cancel-stock.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--marketplace-cancel-stock-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--bot-focus-product-only') || process.argv.includes('--bot-focus-product-check')) {
    await require('./scripts/deploy-bot-focus-product.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--bot-focus-product-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--shipping-secrets-only') || process.argv.includes('--shipping-secrets-check')) {
    await require('./scripts/deploy-shipping-secrets.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--shipping-secrets-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--bot-monitor-only') || process.argv.includes('--bot-monitor-check')) {
    await require('./scripts/deploy-bot-monitor.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--bot-monitor-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // shopee-token-keeper-v1: renovação preventiva com trava, vencimentos, avisos da Marta e chat da Shopee em 410
  if (process.argv.includes('--shopee-tokens-only') || process.argv.includes('--shopee-tokens-check')) {
    await require('./scripts/deploy-shopee-tokens.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--shopee-tokens-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // shopee-refresh-safe-v1: refresh_token de /api/shopee-actions responde só sucesso + vencimentos (sem token no corpo)
  if (process.argv.includes('--shopee-refresh-safe-only') || process.argv.includes('--shopee-refresh-safe-check')) {
    await require('./scripts/deploy-shopee-refresh-safe.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--shopee-refresh-safe-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // agent-monitor-parcelas-v1: parcelas no cartão (tabela da maquininha, regra do PDV) na rota de produtos dos agentes + API do "agentes ajustar" (só módulos; server.js igual)
  if (process.argv.includes('--agent-parcelas-only') || process.argv.includes('--agent-parcelas-check')) {
    await require('./scripts/deploy-agent-monitor-parcelas.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--agent-parcelas-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // grupo-limpeza-v1: proposta decidida sai do grupo (aviso, divisor, comando do dono e respostas); só módulos
  // aniversario-resposta-v1: "obrigado" depois dos parabéns tem resposta própria (gancho no relay da Evolution)
  if (process.argv.includes('--aniversario-resposta-only') || process.argv.includes('--aniversario-resposta-check')) {
    await require('./scripts/deploy-aniversario-resposta.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--aniversario-resposta-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // kit-custo-v1: custo do kit = soma das peças (módulo novo + 1 linha depois do plantão do peso)
  if (process.argv.includes('--kit-custo-only') || process.argv.includes('--kit-custo-check')) {
    await require('./scripts/deploy-kit-custo.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--kit-custo-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // custo-bling-v1: rota do custo para o anúncio parado sem custo (1 linha depois do plantão do peso)
  if (process.argv.includes('--custo-bling-only') || process.argv.includes('--custo-bling-check')) {
    await require('./scripts/deploy-custo-bling.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--custo-bling-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // peso-plantao-v1: peso do Bling vai sozinho para o MdV (módulo novo + 1 linha depois do Telegram)
  if (process.argv.includes('--peso-plantao-only') || process.argv.includes('--peso-plantao-check')) {
    await require('./scripts/deploy-peso-plantao.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--peso-plantao-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // tv-loja-v1: dados e controle da TV da loja (módulo novo, registrado pela lista de preços)
  if (process.argv.includes('--tv-loja-only') || process.argv.includes('--tv-loja-check')) {
    await require('./scripts/deploy-tv-loja.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--tv-loja-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // bling-saida-429-v1: a baixa do PDV no Bling tenta de novo no 429 (módulo novo + 2 trocas no stock-sync)
  if (process.argv.includes('--bling-saida-429-only') || process.argv.includes('--bling-saida-429-check')) {
    await require('./scripts/deploy-bling-saida-429.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--bling-saida-429-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // telegram-agentes-v1: avisos dos agentes no bot do Telegram com botões (módulo novo + 1 linha depois da Clara)
  if (process.argv.includes('--telegram-agentes-only') || process.argv.includes('--telegram-agentes-check')) {
    await require('./scripts/deploy-telegram-agentes.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--telegram-agentes-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // entrada-conferencia-v1: Entrada do MdV conclui o pré-cadastro do Bling (módulo novo + 1 bloco no server.js)
  if (process.argv.includes('--entrada-conferencia-only') || process.argv.includes('--entrada-conferencia-check')) {
    await require('./scripts/deploy-entrada-conferencia.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--entrada-conferencia-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // shopee-entrega-direta-v1: "Preparar envio" da Shopee pelo modo que ela pede (Entrega Direta = coleta).
  if (process.argv.includes('--shopee-entrega-direta-only') || process.argv.includes('--shopee-entrega-direta-check')) {
    await require('./scripts/deploy-shopee-entrega-direta.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--shopee-entrega-direta-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // ml-anuncio-apagado-v1: anúncio apagado pelo ML perde o vínculo (estoque do Bling não trava 40x).
  if (process.argv.includes('--ml-anuncio-apagado-only') || process.argv.includes('--ml-anuncio-apagado-check')) {
    await require('./scripts/deploy-ml-anuncio-apagado.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--ml-anuncio-apagado-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // paridade-canais-v1: API do Meta com as mesmas regras do WhatsApp (áudio, rajada 10 s, lembrete 10 min). Publicar depois do n8n.
  if (process.argv.includes('--meta-paridade-only') || process.argv.includes('--meta-paridade-check')) {
    await require('./scripts/deploy-meta-paridade.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--meta-paridade-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // vitrine-leve-v1 + bling-busca-429-v1: lista da loja mais leve (productReadPrivacy) + 429 do Bling na busca (1 bloco no server.js)
  if (process.argv.includes('--vitrine-leve-only') || process.argv.includes('--vitrine-leve-check')) {
    await require('./scripts/deploy-vitrine-leve.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--vitrine-leve-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // leitor-pc-v1: celular vira leitor de código do PC (módulo novo + 1 linha no server.js)
  if (process.argv.includes('--leitor-pc-only') || process.argv.includes('--leitor-pc-check')) {
    await require('./scripts/deploy-leitor-pc.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--leitor-pc-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--grupo-limpeza-only') || process.argv.includes('--grupo-limpeza-check')) {
    await require('./scripts/deploy-grupo-limpeza.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--grupo-limpeza-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }  // divisor-separado-v1: o divisor dos grupos vai numa mensagem só dele, logo depois do aviso (só módulos; server.js igual)
  if (process.argv.includes('--divisor-separado-only') || process.argv.includes('--divisor-separado-check')) {
    await require('./scripts/deploy-divisor-separado.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--divisor-separado-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // avisos-organizados-v1: layout aprovado dos avisos dos agentes nos grupos (só módulos; server.js igual)
  if (process.argv.includes('--avisos-organizados-only') || process.argv.includes('--avisos-organizados-check')) {
    await require('./scripts/deploy-avisos-organizados.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--avisos-organizados-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // texto-curto-v1: avisos dos agentes com uma ideia por linha (só módulos; server.js igual)
  if (process.argv.includes('--texto-curto-only') || process.argv.includes('--texto-curto-check')) {
    await require('./scripts/deploy-texto-curto.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--texto-curto-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // clara-comandos-v1: 🗂️ Clara dos Comandos + desvio dos grupos no relay da Evolution (sem n8n)
  if (process.argv.includes('--clara-only') || process.argv.includes('--clara-check')) {
    await require('./scripts/deploy-clara-comandos.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--clara-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // agentes-identificados-v1: toda mensagem de agente no grupo começa com o nome de quem manda
  if (process.argv.includes('--agentes-identificados-only') || process.argv.includes('--agentes-identificados-check')) {
    await require('./scripts/deploy-agentes-identificados.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--agentes-identificados-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  // stock-proposals-v1: propostas de correção (Estela/Miguel) + rota de aplicar com aprovação
  if (process.argv.includes('--stock-proposals-only') || process.argv.includes('--stock-proposals-check')) {
    await require('./scripts/deploy-stock-proposals.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--stock-proposals-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--openai-finance-only') || process.argv.includes('--openai-finance-check')) {
    await require('./scripts/deploy-openai-finance.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--openai-finance-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--system-backup-only')) {
    if (apiProc.name !== 'mdv-api' || appDir !== '/var/www/mdv-api') throw new Error('Unexpected API target');
    const backupDir = appDir + '/backups/system-backup-' + Date.now();
    const policyPath = 'services/systemBackupPolicy.cjs';
    await exec('mkdir -p ' + backupDir + ' ' + appDir + '/services');
    for (const file of ['vps_server.js', 'vps_server.cjs', 'server.js']) {
      await exec('cp -p ' + appDir + '/' + file + ' ' + backupDir + '/' + file);
    }
    await upload(localServer, appDir + '/vps_server.js.next.cjs');
    await upload(localServerCjs, appDir + '/vps_server.cjs.next.cjs');
    await upload(localServer, appDir + '/server.js.next.cjs');
    await upload(path.join(__dirname, policyPath), appDir + '/services/systemBackupPolicy.cjs.next.cjs');
    await exec('node --check ' + appDir + '/vps_server.js.next.cjs && node --check ' + appDir + '/vps_server.cjs.next.cjs && node --check ' + appDir + '/server.js.next.cjs && node --check ' + appDir + '/services/systemBackupPolicy.cjs.next.cjs');
    for (const file of ['vps_server.js', 'vps_server.cjs', 'server.js']) {
      await exec('mv ' + appDir + '/' + file + '.next.cjs ' + appDir + '/' + file);
    }
    await exec('mv ' + appDir + '/services/systemBackupPolicy.cjs.next.cjs ' + appDir + '/services/systemBackupPolicy.cjs');
    avisoManutencao.iniciarAteSair('mdv-api', { motivo: 'deploy da API (deploy-vps-server-only.cjs)' });
    console.log((await exec('pm2 restart mdv-api --update-env')).trim());
    console.log('System backup API rollback files: ' + backupDir);
    conn.end();
    return;
  }
  if (process.argv.includes('--seo-family-only') || process.argv.includes('--seo-family-check')) {
    await require('./scripts/deploy-catalog-media.cjs').deploySeoFamily({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--seo-family-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end();
    return;
  }
  if (process.argv.includes('--catalog-media-only') || process.argv.includes('--catalog-media-check')) {
    await require('./scripts/deploy-catalog-media.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--catalog-media-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end();
    return;
  }
  if (process.argv.includes('--delivery-note-only') || process.argv.includes('--delivery-note-check')) {
    await require('./scripts/deploy-sales-delivery.cjs').deployCompletionNote({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--delivery-note-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end();
    return;
  }
  if (process.argv.includes('--sales-delivery-only') || process.argv.includes('--sales-delivery-check')) {
    await require('./scripts/deploy-sales-delivery.cjs').deploy({appDir,apiProc,exec,root:__dirname,
      checkOnly:process.argv.includes('--sales-delivery-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--fiscal-tax-profiles-only') || process.argv.includes('--fiscal-tax-profiles-check')) {
    await require('./scripts/deploy-fiscal-tax-profiles.cjs').deployFiscalTaxProfiles({appDir,apiProc,exec,upload,root:__dirname,checkOnly:process.argv.includes('--fiscal-tax-profiles-check')});
    conn.end();
    return;
  }
  if (process.argv.includes('--nfce-homologation-only') || process.argv.includes('--nfce-homologation-check')) {
    await require('./scripts/deploy-nfce-homologation.cjs').deployNfceHomologation({appDir,apiProc,exec,upload,root:__dirname,checkOnly:process.argv.includes('--nfce-homologation-check')});
    conn.end();
    return;
  }
  if (process.argv.includes('--bling-fiscal-sync-only') || process.argv.includes('--bling-fiscal-sync-check')) {
    await require('./scripts/deploy-accountant-portal.cjs').deployBlingFiscalSync({appDir,apiProc,exec,upload,root:__dirname,checkOnly:process.argv.includes('--bling-fiscal-sync-check')});
    conn.end();
    return;
  }
  if (process.argv.includes('--accountant-portal-only') || process.argv.includes('--accountant-portal-check')) {
    await require('./scripts/deploy-accountant-portal.cjs').deployAccountantPortal({appDir,apiProc,exec,upload,root:__dirname,checkOnly:process.argv.includes('--accountant-portal-check')});
    conn.end();
    return;
  }
  if (process.argv.includes('--tax-validation-only')) {
    if (apiProc.name !== 'mdv-api' || appDir !== '/var/www/mdv-api') throw new Error('Unexpected API target');
    const files = ['services/fiscalTaxValidationCore.cjs', 'services/companyFiscalServer.cjs', 'services/accountantPortalServer.cjs'];
    const backupDir = `${appDir}/backups/tax-validation-${Date.now()}`;
    await exec(`mkdir -p ${backupDir}`);
    for (const file of files) {
      await exec(`cp -p ${appDir}/${file} ${backupDir}/${path.basename(file)}`);
      await upload(path.join(__dirname, file), `${appDir}/${file}.next.cjs`);
      await exec(`node --check ${appDir}/${file}.next.cjs`);
    }
    for (const file of files) await exec(`mv ${appDir}/${file}.next.cjs ${appDir}/${file}`);
    avisoManutencao.iniciarAteSair('mdv-api', { motivo: 'deploy da API (deploy-vps-server-only.cjs)' });
    console.log((await exec('pm2 restart mdv-api')).trim());
    console.log(`Tax validation backup: ${backupDir}`);
    conn.end();
    return;
  }
  if (process.argv.includes('--bling-stock-reconcile-only')) {
    await withSftp(sftp => require('./scripts/deploy-bling-stock-reconcile.cjs')({
      appDir, apiProc, exec, root: __dirname,
      read: file => readRemoteText(sftp, file),
      write: (file, content) => writeRemoteText(sftp, file, content),
    }));
    conn.end();
    return;
  }
  if (process.argv.includes('--mercado-livre-only')) {
    if (apiProc.name !== 'mdv-api' || appDir !== '/var/www/mdv-api') throw new Error('Unexpected API target');
    const erpReadKey = String(process.env.MERCADO_LIVRE_ERP_READ_KEY || '');
    if (Buffer.byteLength(erpReadKey, 'utf8') < 32 || Buffer.byteLength(erpReadKey, 'utf8') > 256) {
      throw new Error('MERCADO_LIVRE_ERP_READ_KEY must contain 32 to 256 bytes');
    }
    const target = `${appDir}/${mercadoLivreServicePath}`;
    const staged = `${target}.next.cjs`;
    const backupDir = `${appDir}/backups/mercado-livre-${Date.now()}`;
    await exec(`mkdir -p ${backupDir}`);
    await exec(`cp -p ${target} ${backupDir}/mercadoLivreServer.cjs`);
    const remoteEnv = `${appDir}/.env`;
    const remoteEnvBackup = `${backupDir}/.env`;
    const remoteSecretDir = `${appDir}/.secrets`;
    const remoteEnvNext = `${remoteSecretDir}/mercado-livre.env.next`;
    await exec(`if [ -f ${remoteEnv} ]; then cp -p ${remoteEnv} ${remoteEnvBackup}; fi`);
    await exec(`mkdir -p ${remoteSecretDir} && chmod 700 ${remoteSecretDir}`);
    await withSftp(async (sftp) => {
      const currentEnv = await readRemoteText(sftp, remoteEnv);
      await writeRemoteText(sftp, remoteEnvNext, upsertEnv(currentEnv, {
        MERCADO_LIVRE_ERP_READ_KEY: erpReadKey,
        ...mercadoLivreStockWriteEnv,
      }));
    });
    await exec(`chmod 600 ${remoteEnvNext} && mv ${remoteEnvNext} ${remoteEnv} && chmod 600 ${remoteEnv}`);
    const publicationTarget = `${appDir}/${mercadoLivrePublicationPath}`;
    await exec(`if [ -f ${publicationTarget} ]; then cp -p ${publicationTarget} ${backupDir}/mercadoLivrePublication.cjs; fi`);
    await upload(path.join(__dirname, mercadoLivrePublicationPath), `${publicationTarget}.next.cjs`);
    await exec(`node --check ${publicationTarget}.next.cjs`);
    await upload(path.join(__dirname, mercadoLivreServicePath), staged);
    await exec(`node --check ${staged}`);
    const priceTarget = `${appDir}/${mercadoLivreListingPricePath}`;
    await exec(`if [ -f ${priceTarget} ]; then cp -p ${priceTarget} ${backupDir}/mercadoLivreListingPrice.cjs; fi`);
    await upload(path.join(__dirname, mercadoLivreListingPricePath), `${priceTarget}.next.cjs`);
    await exec(`node --check ${priceTarget}.next.cjs`);
    const stockTarget = `${appDir}/${mercadoLivreListingStockPath}`;
    await exec(`if [ -f ${stockTarget} ]; then cp -p ${stockTarget} ${backupDir}/mercadoLivreListingStock.cjs; fi`);
    await upload(path.join(__dirname, mercadoLivreListingStockPath), `${stockTarget}.next.cjs`);
    await exec(`node --check ${stockTarget}.next.cjs`);
    await exec(`mv ${priceTarget}.next.cjs ${priceTarget}`);
    await exec(`mv ${stockTarget}.next.cjs ${stockTarget}`);
    await exec(`mv ${publicationTarget}.next.cjs ${publicationTarget}`);
    await exec(`mv ${staged} ${target}`);
    avisoManutencao.iniciarAteSair('mdv-api', { motivo: 'deploy da API (deploy-vps-server-only.cjs)' });
    console.log((await exec('pm2 restart mdv-api')).trim());
    console.log(`Mercado Livre read key configured; ERP publication disabled; ERP stock write ${mercadoLivreStockWriteEnv.MDV_ERP_STOCK_WRITE_ENABLED === '1' ? 'explicitly enabled' : 'disabled'}; ERP price write ${mercadoLivreStockWriteEnv.MDV_ERP_PRICE_WRITE_ENABLED === '1' ? 'explicitly enabled' : 'disabled'}; backup: ${backupDir}`);
    conn.end();
    return;
  }
  if (process.argv.includes('--mercado-livre-stock-read-only')) {
    await require('./scripts/deploy-mercado-livre-stock-read.cjs').deployMercadoLivreStockRead({
      appDir, apiProc, exec, upload, root: __dirname,
    });
    conn.end();
    return;
  }
  if (process.argv.includes('--central-printing-only')) {
    await require('./scripts/deploy-central-printing.cjs')({ appDir, apiProc, exec, upload, root: __dirname });
    conn.end();
    return;
  }
  if (process.argv.includes('--sales-marketplaces-only')) {
    if (apiProc.name !== 'mdv-api' || appDir !== '/var/www/mdv-api') throw new Error('Unexpected API target');
    // deploy-committed-files-guard-v1: so publica arquivos iguais ao commit; trabalho nao commitado
    // (de outra pessoa ou agente) nao pode subir junto para producao.
    {
      const guardFiles = ['vps_server.js', 'vps_server.cjs', mercadoLivreServicePath, mercadoLivrePublicationPath, marketplaceSalesStorePath, tiktokFinanceFeesPath, marketplaceSaleFinancialsPath];
      const { spawnSync } = require('child_process');
      const dirty = spawnSync('git', ['status', '--porcelain', '--', ...guardFiles], { cwd: __dirname, encoding: 'utf8' });
      if (dirty.status !== 0) throw new Error('Nao foi possivel conferir o git antes de publicar.');
      if (dirty.stdout.trim()) throw new Error(`Publicacao cancelada: arquivos com alteracoes nao commitadas:\n${dirty.stdout.trim()}`);
    }
    const runtimePath = String(apiProc.pm2_env?.pm_exec_path || '');
    const runtimeFile = runtimePath.endsWith('/server.js')
      ? 'server.js'
      : runtimePath.endsWith('/vps_server.cjs') ? 'vps_server.cjs' : '';
    if (!runtimeFile) throw new Error(`Unexpected API runtime for selective sales deploy: ${runtimePath}`);
    const backupDir = `${appDir}/backups/sales-marketplaces-${Date.now()}`;
    const serverTarget = `${appDir}/${runtimeFile}`;
    const localRuntime = runtimeFile === 'server.js' ? localServer : localServerCjs;
    const mercadoLivreTarget = `${appDir}/${mercadoLivreServicePath}`;
    await exec(`mkdir -p ${backupDir} ${appDir}/services`);
    await exec(`cp -p ${serverTarget} ${backupDir}/${runtimeFile} && cp -p ${mercadoLivreTarget} ${backupDir}/mercadoLivreServer.cjs`);
    await upload(localRuntime, `${serverTarget}.next.cjs`);
    await upload(path.join(__dirname, mercadoLivreServicePath), `${mercadoLivreTarget}.next.cjs`);
    const publicationTarget = `${appDir}/${mercadoLivrePublicationPath}`;
    await exec(`if [ -f ${publicationTarget} ]; then cp -p ${publicationTarget} ${backupDir}/mercadoLivrePublication.cjs; fi`);
    await upload(path.join(__dirname, mercadoLivrePublicationPath), `${publicationTarget}.next.cjs`);
    await exec(`node --check ${publicationTarget}.next.cjs`);
    await exec(`mv ${publicationTarget}.next.cjs ${publicationTarget}`);
    // marketplace-sales-store-v1: cache MySQL das vendas de marketplace usado por /admin/marketplace-sales.
    const marketplaceSalesStoreTarget = `${appDir}/${marketplaceSalesStorePath}`;
    await exec(`if [ -f ${marketplaceSalesStoreTarget} ]; then cp -p ${marketplaceSalesStoreTarget} ${backupDir}/marketplaceSalesStore.cjs; fi`);
    await upload(path.join(__dirname, marketplaceSalesStorePath), `${marketplaceSalesStoreTarget}.next.cjs`);
    await exec(`node --check ${marketplaceSalesStoreTarget}.next.cjs && mv ${marketplaceSalesStoreTarget}.next.cjs ${marketplaceSalesStoreTarget}`);
    // tiktok-finance-fees-v1: módulo exigido pelo server.js (taxas reais do TikTok); sobe antes da troca do servidor.
    const tiktokFinanceFeesTarget = `${appDir}/${tiktokFinanceFeesPath}`;
    await exec(`if [ -f ${tiktokFinanceFeesTarget} ]; then cp -p ${tiktokFinanceFeesTarget} ${backupDir}/tiktokFinanceFees.cjs; fi`);
    await upload(path.join(__dirname, tiktokFinanceFeesPath), `${tiktokFinanceFeesTarget}.next.cjs`);
    await exec(`node --check ${tiktokFinanceFeesTarget}.next.cjs && mv ${tiktokFinanceFeesTarget}.next.cjs ${tiktokFinanceFeesTarget}`);
    // marketplace-sale-financials-ml-tiktok-v1: financeiro da venda (Shopee, Mercado Livre e TikTok) exigido pelo servidor.
    const marketplaceSaleFinancialsTarget = `${appDir}/${marketplaceSaleFinancialsPath}`;
    await exec(`if [ -f ${marketplaceSaleFinancialsTarget} ]; then cp -p ${marketplaceSaleFinancialsTarget} ${backupDir}/marketplaceSaleFinancials.cjs; fi`);
    await upload(path.join(__dirname, marketplaceSaleFinancialsPath), `${marketplaceSaleFinancialsTarget}.next.cjs`);
    await exec(`node --check ${marketplaceSaleFinancialsTarget}.next.cjs && mv ${marketplaceSaleFinancialsTarget}.next.cjs ${marketplaceSaleFinancialsTarget}`);
    await exec(`node --check ${serverTarget}.next.cjs && node --check ${mercadoLivreTarget}.next.cjs`);
    await exec(`mv ${serverTarget}.next.cjs ${serverTarget} && mv ${mercadoLivreTarget}.next.cjs ${mercadoLivreTarget}`);
    avisoManutencao.iniciarAteSair('mdv-api', { motivo: 'deploy da API (deploy-vps-server-only.cjs)' });
    console.log((await exec('pm2 restart mdv-api --update-env')).trim());
    console.log(`Sales marketplaces backup: ${backupDir}`);
    conn.end();
    return;
  }
  if (process.argv.includes('--catalog-entry-only')) {
    if (apiProc.name !== 'mdv-api' || appDir !== '/var/www/mdv-api') throw new Error('Unexpected API target');
    // deploy-committed-files-guard-v1: so publica arquivos iguais ao commit.
    // Inclui os modulos exigidos (transitivamente) por catalogEntryServer.cjs: faltar um derruba a API no boot.
    const catalogEntryServices = [
      'services/catalogEntryCore.cjs',
      'services/catalogEntryServer.cjs',
      'services/smartphoneModelFamily.cjs',
      'services/productSku.cjs',
      'services/smartphonePriceGroupsServer.cjs',
      'services/smartphonePriceGroupsCore.cjs',
      'services/physicalRamCore.cjs',
      'services/smartphoneMovingAverageServer.cjs',
      'services/smartphoneMovingAverageCore.cjs',
      // v1.2.801: a porta unica finaliza o pre-cadastro de foto (catalogEntryServer exige smartphonePhotoIntakeCore).
      'services/smartphonePhotoIntakeServer.cjs',
      'services/smartphonePhotoIntakeCore.cjs',
      'services/smartphoneBarcodeCrossCheck.cjs',
      'services/smartphoneBarcodeReader.cjs',
      // v1.2.814: o server.js (de vps_server.js) passou a exigir o modulo do complemento do titulo.
      'services/catalogTitleServer.cjs',
    ];
    {
      const guardFiles = ['vps_server.js', 'vps_server.cjs', ...catalogEntryServices];
      const { spawnSync } = require('child_process');
      const dirty = spawnSync('git', ['status', '--porcelain', '--', ...guardFiles], { cwd: __dirname, encoding: 'utf8' });
      if (dirty.status !== 0) throw new Error('Nao foi possivel conferir o git antes de publicar.');
      if (dirty.stdout.trim()) throw new Error(`Publicacao cancelada: arquivos com alteracoes nao commitadas:\n${dirty.stdout.trim()}`);
    }
    const runtimePath = String(apiProc.pm2_env?.pm_exec_path || '');
    const runtimeFile = runtimePath.endsWith('/server.js')
      ? 'server.js'
      : runtimePath.endsWith('/vps_server.cjs') ? 'vps_server.cjs' : '';
    if (!runtimeFile) throw new Error(`Unexpected API runtime for selective catalog-entry deploy: ${runtimePath}`);
    const backupDir = `${appDir}/backups/catalog-entry-${Date.now()}`;
    const serverTarget = `${appDir}/${runtimeFile}`;
    const localRuntime = runtimeFile === 'server.js' ? localServer : localServerCjs;
    const targets = [
      { local: localRuntime, target: serverTarget, backup: runtimeFile },
      ...catalogEntryServices.map(file => ({ local: path.join(__dirname, file), target: `${appDir}/${file}`, backup: path.basename(file) })),
    ];
    await exec(`mkdir -p ${backupDir} ${appDir}/services`);
    for (const t of targets) await exec(`if [ -f ${t.target} ]; then cp -p ${t.target} ${backupDir}/${t.backup}; fi`);
    for (const t of targets) await upload(t.local, `${t.target}.next.cjs`);
    for (const t of targets) await exec(`node --check ${t.target}.next.cjs`);
    for (const t of targets) await exec(`mv ${t.target}.next.cjs ${t.target}`);
    avisoManutencao.iniciarAteSair('mdv-api', { motivo: 'deploy da API (deploy-vps-server-only.cjs)' });
    console.log((await exec('pm2 restart mdv-api')).trim());
    console.log(`Catalog entry backup: ${backupDir}`);
    conn.end();
    return;
  }
  if (process.argv.includes('--marketing-scenes-migration-only')) {
    await applyMarketingScenesMigration({ appDir, apiProc, exec, upload, root: __dirname });
    conn.end();
    return;
  }
  if (process.argv.includes('--company-fiscal-migration-only')) {
    await applyCompanyFiscalMigration({ appDir, apiProc }); conn.end(); return;
  }
  if (process.argv.includes('--company-fiscal-only')) {
    await deployCompanyFiscalOnly(appDir, apiProc); conn.end(); return;
  }
  if (process.argv.includes('--marketing-scenes-only')) {
    if (apiProc.name !== 'mdv-api' || appDir !== '/var/www/mdv-api') throw new Error('Unexpected API target');
    const backupDir = `${appDir}/backups/marketing-scenes-${Date.now()}`;
    await exec(`mkdir -p ${backupDir} ${appDir}/services`);
    for (const file of [marketingCampaignServicePath, 'services/whatsappStatusReconcile.cjs', 'services/marketingScenesServer.cjs', 'services/marketingSceneCore.mjs', ...metaAttendanceServicePaths]) {
      await exec(`if test -f ${appDir}/${file}; then cp ${appDir}/${file} ${backupDir}/${path.basename(file)}; fi`);
      await upload(path.join(__dirname, file), remotePathJoin(appDir, file));
      console.log(`Uploaded ${file}`);
    }
    await exec(`node --check ${appDir}/services/marketingScenesServer.cjs`);
    avisoManutencao.iniciarAteSair('mdv-api', { motivo: 'deploy da API (deploy-vps-server-only.cjs)' });
    console.log((await exec('pm2 restart mdv-api')).trim());
    console.log(`Marketing scenes backup: ${backupDir}`);
    conn.end();
    return;
  }
  if (process.argv.includes('--smartphone-price-groups-only') || process.argv.includes('--smartphone-price-groups-check')) {
    await require('./scripts/deploy-smartphone-price-groups.cjs').deploy({ appDir, apiProc, exec, root: __dirname,
      checkOnly: process.argv.includes('--smartphone-price-groups-check'),
      read: remote => withSftp(sftp => readRemoteText(sftp, remote)),
      write: (remote, content) => withSftp(sftp => writeRemoteText(sftp, remote, content)),
    });
    conn.end(); return;
  }
  if (process.argv.includes('--moving-average-only')) {
    if (apiProc.name !== 'mdv-api') throw new Error('Unexpected API target');
    await require('./scripts/deploy-smartphone-moving-average.cjs').deploy({ exec, upload, appDir });
    conn.end();
    return;
  }
  if (process.argv.includes('--photo-intake-only')) {
    if (apiProc.name !== 'mdv-api' || !/^\/var\/www\/[a-zA-Z0-9_-]+$/.test(appDir)) throw new Error('Unexpected API target');
    await assertSmartphoneMovingAverageSchema(appDir);
    const backupDir = `${appDir}/backups/photo-intake-${Date.now()}`;
    await exec(`mkdir -p ${backupDir}`);
    for (const file of smartphonePhotoIntakeServiceFiles) {
      await exec(`if test -f ${appDir}/${file}; then cp ${appDir}/${file} ${backupDir}/${path.basename(file)}; fi`);
    }
    await uploadSmartphonePhotoIntakeFiles(appDir);
    await exec(`node --check ${appDir}/services/smartphonePhotoIntakeServer.cjs && node --check ${appDir}/services/modelBlingMapping.mjs`);
    avisoManutencao.iniciarAteSair('mdv-api', { motivo: 'deploy da API (deploy-vps-server-only.cjs)' });
    console.log((await exec('pm2 restart mdv-api')).trim());
    console.log(`Photo intake backup: ${backupDir}`);
    conn.end();
    return;
  }
  await assertSmartphoneMovingAverageSchema(appDir);
  console.log(`Uploading server to ${appDir}`);
  await exec(`mkdir -p ${appDir}/services`);
  await upload(path.join(__dirname, 'services/whatsappStatusHealth.cjs'), remotePathJoin(appDir, 'services/whatsappStatusHealth.cjs'));
  await upload(path.join(__dirname, 'services/whatsappStatusSender.cjs'), remotePathJoin(appDir, 'services/whatsappStatusSender.cjs'));
  await upload(path.join(__dirname, 'services/whatsappStatusReconcile.cjs'), remotePathJoin(appDir, 'services/whatsappStatusReconcile.cjs'));
  await upload(path.join(__dirname, 'services/productReadPrivacy.cjs'), remotePathJoin(appDir, 'services/productReadPrivacy.cjs'));
  await upload(path.join(__dirname, 'services/serializedSaleFinalization.cjs'), remotePathJoin(appDir, 'services/serializedSaleFinalization.cjs'));
  await upload(path.join(__dirname, 'services/cashSessionCutoff.cjs'), remotePathJoin(appDir, 'services/cashSessionCutoff.cjs'));
  await exec(`node --check ${appDir}/services/cashSessionCutoff.cjs`);
  await upload(path.join(__dirname, 'services/unitVisibility.cjs'), remotePathJoin(appDir, 'services/unitVisibility.cjs'));
  await upload(path.join(__dirname, 'services/unitStatusSchema.cjs'), remotePathJoin(appDir, 'services/unitStatusSchema.cjs'));
  await upload(path.join(__dirname, 'services/openAiFinanceServer.cjs'), remotePathJoin(appDir, 'services/openAiFinanceServer.cjs'));
  await exec(`node --check ${appDir}/services/openAiFinanceServer.cjs`);
  await exec(`node --check ${appDir}/services/whatsappStatusHealth.cjs`);
  await exec(`node --check ${appDir}/services/whatsappStatusSender.cjs`);
  await exec(`node --check ${appDir}/services/whatsappStatusReconcile.cjs`);
  await upload(localServer, `${appDir}/vps_server.js`);
  await upload(localServerCjs, `${appDir}/vps_server.cjs`);
  await upload(localServer, `${appDir}/server.js`);
  await upload(path.join(__dirname, 'services/systemBackupPolicy.cjs'), remotePathJoin(appDir, 'services/systemBackupPolicy.cjs'));
  await uploadAutoresponderEngineFiles(appDir);
  await uploadSignedWarrantyFiles(appDir);
  await uploadMobileSalesPushFiles(appDir);
  await uploadMarketingCampaignFiles(appDir);
  await upload(path.join(__dirname, n8nBotConversationContextPath), remotePathJoin(appDir, n8nBotConversationContextPath));
  console.log(`Uploaded ${n8nBotConversationContextPath}`);
  await upload(path.join(__dirname, evolutionWebhookRelayPath), remotePathJoin(appDir, evolutionWebhookRelayPath));
  console.log(`Uploaded ${evolutionWebhookRelayPath}`);
  await upload(path.join(__dirname, 'services/botErrorAlerts.cjs'), remotePathJoin(appDir, 'services/botErrorAlerts.cjs'));
  console.log('Uploaded services/botErrorAlerts.cjs');
  await upload(path.join(__dirname, 'services/blingNfeLaunchGuard.cjs'), remotePathJoin(appDir, 'services/blingNfeLaunchGuard.cjs')); // bling-nfe-launch-guard-v1
  console.log('Uploaded services/blingNfeLaunchGuard.cjs');
  await upload(path.join(__dirname, n8nAdminHandoffRelayPath), remotePathJoin(appDir, n8nAdminHandoffRelayPath));
  console.log(`Uploaded ${n8nAdminHandoffRelayPath}`);
  await upload(path.join(__dirname, customerSelfServicePath), remotePathJoin(appDir, customerSelfServicePath));
  console.log(`Uploaded ${customerSelfServicePath}`);
  await upload(path.join(__dirname, customerGoogleAuthPath), remotePathJoin(appDir, customerGoogleAuthPath));
  console.log(`Uploaded ${customerGoogleAuthPath}`);
  await upload(path.join(__dirname, 'services/customerPhoneVerificationServer.cjs'), remotePathJoin(appDir, 'services/customerPhoneVerificationServer.cjs'));
  await upload(path.join(__dirname, autoresponderCatalogPreferencesPath), remotePathJoin(appDir, autoresponderCatalogPreferencesPath));
  console.log(`Uploaded ${autoresponderCatalogPreferencesPath}`);
  await upload(path.join(__dirname, 'services/legacyCatalogSeo.cjs'), remotePathJoin(appDir, 'services/legacyCatalogSeo.cjs'));
  await upload(path.join(__dirname, 'services/metaCatalogFeedServer.cjs'), remotePathJoin(appDir, 'services/metaCatalogFeedServer.cjs'));
  await uploadSmartphonePhotoIntakeFiles(appDir);
  await uploadMercadoLivreFiles(appDir);
  await exec(`mkdir -p ${appDir}/services ${appDir}/utils`);
  for (const relativePath of tiktokShopAutomationPaths) {
    await upload(path.join(__dirname, relativePath), remotePathJoin(appDir, relativePath));
    console.log(`Uploaded ${relativePath}`);
  }
  for (const relativePath of productRuntimePaths) {
    await upload(path.join(__dirname, relativePath), remotePathJoin(appDir, relativePath));
    console.log(`Uploaded ${relativePath}`);
  }
  await exec(`mkdir -p ${appDir}/data/fiscal`);
  for (const file of companyFiscalServicePaths) {
    await upload(path.join(__dirname, file), remotePathJoin(appDir, file));
    console.log(`Uploaded ${file}`);
  }
  await applyCompanyFiscalMigration({ appDir, apiProc });
  await upload(path.join(__dirname, 'services/customerDebtReminderCore.cjs'), remotePathJoin(appDir, 'services/customerDebtReminderCore.cjs'));
  console.log('Uploaded services/customerDebtReminderCore.cjs');
  await upload(path.join(__dirname, 'utils/installmentCalculations.cjs'), remotePathJoin(appDir, 'utils/installmentCalculations.cjs'));
  console.log('Uploaded utils/installmentCalculations.cjs');
  const remoteFirebaseCredentialPath = await ensureRemoteFirebaseCredentials(appDir);
  await ensureRemoteAdminEnv(appDir, remoteFirebaseCredentialPath);
  await ensureRemoteMediaDocumentDependencies(appDir);
  await ensureRemoteMobileSalesDependencies(appDir);
  await ensureRemoteFiscalDependencies(appDir);
  const restartOutput = await exec(`pm2 restart ${apiProc.name} --update-env`);
  console.log(restartOutput.trim());
  conn.end();
}

if (require.main === module) main().catch((err) => {
  console.error(err.message);
  conn.end();
  process.exit(1);
});
